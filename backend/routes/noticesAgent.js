const router = require('express').Router();
const dns = require('dns').promises;
const net = require('net');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { Type, ThinkingLevel } = require('@google/genai');
const { GEMINI_MODEL, getGeminiClient, classifyGeminiError, generateWithRetry } = require('../utils/gemini');

// Dedicated limiter to protect Gemini API quota and outbound fetches
const aiNoticeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many AI summary requests — please wait a few minutes and try again.' }
});

// Memory-only upload for CUSB notice PDFs & screenshots (max 10 MB, never touches disk)
const uploadNotice = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 }
});

// Official CUSB hosts strictly allowlisted for server-side fetching (blocks SSRF)
const ALLOWED_HOSTS = new Set([
  'cusb.ac.in',
  'www.cusb.ac.in',
  'cusb.samarth.ac.in',
  'cusbcuet.samarth.edu.in',
  'cusbadmission.samarth.edu.in'
]);

const NOTICE_CATEGORIES = [
  {
    id: 'all',
    label: 'All Important',
    shortLabel: 'All',
    description: 'Latest urgent university notices, exam updates, academic circulars & deadlines',
    seedUrl: 'https://www.cusb.ac.in/'
  },
  {
    id: 'exams',
    label: 'Exams & Results',
    shortLabel: 'Exams',
    description: 'Exam schedules, admit cards, form deadlines, results & revaluation notices',
    seedUrl: 'https://www.cusb.ac.in/examination/'
  },
  {
    id: 'admissions',
    label: 'Admissions & CUET',
    shortLabel: 'Admissions',
    description: 'UG/PG/PhD cut-offs, merit lists, counselling schedules & fee submission dates',
    seedUrl: 'https://www.cusb.ac.in/admission/'
  },
  {
    id: 'academics',
    label: 'Academic & Calendar',
    shortLabel: 'Academics',
    description: 'Academic calendar, semester registration, holidays, timetable & department circulars',
    seedUrl: 'https://www.cusb.ac.in/academics/'
  },
  {
    id: 'hostel',
    label: 'Hostels & Scholarships',
    shortLabel: 'Hostel',
    description: 'Hostel allotment lists, mess fees, fellowship & scholarship circulars',
    seedUrl: 'https://www.cusb.ac.in/'
  },
  {
    id: 'recruitment',
    label: 'Jobs & Tenders',
    shortLabel: 'Jobs',
    description: 'Faculty, non-teaching, project staff recruitment, walk-in interviews & fellowships',
    seedUrl: 'https://www.cusb.ac.in/'
  }
];

const CATEGORY_MAP = new Map(NOTICE_CATEGORIES.map((c) => [c.id, c]));

// Short-lived in-memory cache for successful live page scans
const scanCache = new Map();
const SCAN_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 40;

function detectAllowedNoticeMime(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // PDF: %PDF-
  if (buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d) {
    return 'application/pdf';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.toLowerCase();
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fe80:') || norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (norm.startsWith('::ffff:')) return isPrivateOrReservedIp(norm.slice(7));
    return false;
  }
  return true;
}

function isAllowedCusbHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/\.$/, '');
  if (!host || net.isIP(host)) return false;
  if (ALLOWED_HOSTS.has(host)) return true;
  if (host.endsWith('.cusb.ac.in')) return true;
  return false;
}

function validateCusbUrl(rawUrl) {
  if (typeof rawUrl !== 'string') return { ok: false, error: 'Please provide a valid CUSB URL.' };
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 1000) return { ok: false, error: 'URL is empty or too long.' };

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid URL format. Paste a link starting with https://www.cusb.ac.in/...' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Only http:// and https:// URLs are allowed.' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URLs with embedded credentials are not allowed.' };
  }
  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    return { ok: false, error: 'Only standard web ports are allowed.' };
  }
  if (!isAllowedCusbHost(parsed.hostname)) {
    return {
      ok: false,
      error: 'Only official CUSB URLs (cusb.ac.in or CUSB Samarth portals) can be fetched.'
    };
  }
  return { ok: true, url: parsed.toString(), parsed };
}

function sanitizePublicUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    return u.toString();
  } catch {
    return '';
  }
}

async function assertPublicHost(hostname) {
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) throw new Error('DNS resolution failed');
  for (const r of records) {
    if (isPrivateOrReservedIp(r.address)) {
      throw new Error('Blocked non-public address');
    }
  }
}

async function readLimitedBuffer(response, maxBytes) {
  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength && contentLength > maxBytes) {
    throw new Error('Notice file is too large to analyze directly.');
  }
  if (!response.body || typeof response.body.getReader !== 'function') {
    const ab = await response.arrayBuffer();
    if (ab.byteLength > maxBytes) throw new Error('Notice file exceeds size limit.');
    return Buffer.from(ab);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error('Notice file exceeds size limit.');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

// Fetches an allowlisted CUSB URL safely with manual redirect verification, DNS check, timeout & size limit.
async function fetchCusbResource(initialUrl, timeoutMs = 8000) {
  let currentUrl = initialUrl;
  for (let hop = 0; hop <= 3; hop++) {
    const check = validateCusbUrl(currentUrl);
    if (!check.ok) throw new Error(check.error);

    await assertPublicHost(check.parsed.hostname);

    const res = await fetch(check.url, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/pdf,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-IN,en;q=0.9'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc) throw new Error('Redirect without target');
      currentUrl = new URL(loc, check.url).toString();
      continue;
    }

    if (!res.ok) {
      throw new Error(`Upstream HTTP ${res.status}`);
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const isPdf = contentType.includes('application/pdf') || /\.pdf(\?|$)/i.test(check.url);
    const maxBytes = isPdf ? 10 * 1024 * 1024 : 1.5 * 1024 * 1024;
    const buffer = await readLimitedBuffer(res, maxBytes);

    return {
      finalUrl: check.url,
      contentType,
      isPdf,
      buffer
    };
  }
  throw new Error('Too many redirects');
}

function decodeHtmlEntities(str) {
  return str
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n) => {
      const code = Number(n);
      return code >= 32 && code <= 126 ? String.fromCharCode(code) : ' ';
    });
}

function extractHtmlSignals(html, baseUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  const linkSeen = new Set();
  const links = [];
  const anchorRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = anchorRegex.exec(html)) !== null && links.length < 45) {
    const rawHref = m[1].trim();
    if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('mailto:') || rawHref.startsWith('tel:') || rawHref.startsWith('javascript:')) {
      continue;
    }
    let resolved = '';
    try {
      resolved = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }
    const safeUrl = sanitizePublicUrl(resolved);
    if (!safeUrl || linkSeen.has(safeUrl)) continue;
    const label = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (label.length < 4) continue;
    if (/notice|circular|exam|admiss|result|date|schedule|list|merit|hostel|scholarship|fee|calendar|interview|pdf|notification|order|office/i.test(`${safeUrl} ${label}`)) {
      linkSeen.add(safeUrl);
      links.push({ title: label.slice(0, 180), url: safeUrl });
    }
  }

  const cleaned = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    pageTitle,
    text: cleaned.slice(0, 18000),
    links
  };
}

function parseJsonSafe(rawText, fallback) {
  if (!rawText || typeof rawText !== 'string') return fallback;
  let s = rawText.trim();
  if (s.startsWith('```')) {
    s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }
  try {
    return JSON.parse(s);
  } catch {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(s.slice(start, end + 1));
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

const SCAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    briefing: {
      type: Type.STRING,
      description: 'A crisp 2-sentence overview of the most important CUSB updates for students right now.'
    },
    notices: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Clear notice headline.' },
          category: { type: Type.STRING, description: 'One of: Exams, Admissions, Academics, Hostel, Recruitment, General.' },
          priority: { type: Type.STRING, description: 'One of: urgent, important, info.' },
          date: { type: Type.STRING, description: 'Issued date if mentioned, else empty string.' },
          deadline: { type: Type.STRING, description: 'Key deadline or last date if any, else empty string.' },
          whoItAffects: { type: Type.STRING, description: 'Which students/departments this affects.' },
          summary: { type: Type.STRING, description: '2-3 crisp sentences capturing the essential details students must know.' },
          actionItems: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Up to 3 short, concrete student action steps.'
          },
          sourceUrl: { type: Type.STRING, description: 'Official https:// source URL from the page links if available, else empty string.' }
        },
        required: ['title', 'category', 'priority', 'summary']
      }
    }
  },
  required: ['briefing', 'notices']
};

const DEEP_SUMMARY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    title: { type: Type.STRING, description: 'Official notice title or concise headline.' },
    category: { type: Type.STRING, description: 'One of: Exams, Admissions, Academics, Hostel, Recruitment, General.' },
    priority: { type: Type.STRING, description: 'One of: urgent, important, info.' },
    issuedDate: { type: Type.STRING, description: 'Notice issue date or reference number if present, else empty string.' },
    tldr: { type: Type.STRING, description: 'Clear 1-2 sentence TL;DR explaining what this notice means for students.' },
    whoItAffects: { type: Type.STRING, description: 'Specific courses, semesters, batches, or applicants affected.' },
    keyDates: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          label: { type: Type.STRING },
          date: { type: Type.STRING }
        },
        required: ['label', 'date']
      },
      description: 'Important dates, deadlines, exam dates, or counselling slots mentioned.'
    },
    keyPoints: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: '3 to 6 concise bullet points covering fees, rules, venues, or eligibility.'
    },
    actionChecklist: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Step-by-step actions the student needs to complete.'
    },
    requiredDocuments: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Documents, forms, or IDs mentioned (empty array if none).'
    },
    answerToQuestion: {
      type: Type.STRING,
      description: 'Direct answer if the student asked a specific question; otherwise empty string.'
    }
  },
  required: ['title', 'category', 'priority', 'tldr', 'keyPoints']
};

const SUMMARY_SYSTEM_INSTRUCTION = [
  'You are the CampusConnect CUSB Notice Summary Agent for Central University of South Bihar (CUSB) students.',
  'Read the provided official notice, circular, PDF, or screenshot carefully and extract all critical student details: TL;DR, affected courses/batches, exact dates & deadlines, fees/rules, step-by-step action checklist, and required documents.',
  'Be concise, scannable, and strictly factual. Never invent dates, notice numbers, amounts, or rules that are not present in the source.',
  'Return strictly valid JSON matching the provided schema.'
].join(' ');

function normalizePriority(p) {
  const v = String(p || '').toLowerCase().trim();
  if (v === 'urgent' || v === 'high') return 'urgent';
  if (v === 'important' || v === 'medium') return 'important';
  return 'info';
}

function formatSummaryResponse(parsed, extra = {}) {
  return {
    mode: extra.mode || 'pasted-text',
    sourceUrl: extra.sourceUrl || '',
    fileName: extra.fileName || '',
    analyzedAt: new Date().toISOString(),
    title: String(parsed?.title || 'CUSB Notice Summary').slice(0, 240),
    category: String(parsed?.category || 'General').slice(0, 40),
    priority: normalizePriority(parsed?.priority),
    issuedDate: String(parsed?.issuedDate || '').slice(0, 80),
    tldr: String(parsed?.tldr || '').slice(0, 900),
    whoItAffects: String(parsed?.whoItAffects || 'CUSB Students').slice(0, 180),
    keyDates: (Array.isArray(parsed?.keyDates) ? parsed.keyDates : [])
      .map((d) => ({
        label: String(d?.label || '').trim().slice(0, 120),
        date: String(d?.date || '').trim().slice(0, 80)
      }))
      .filter((d) => d.label && d.date)
      .slice(0, 10),
    keyPoints: (Array.isArray(parsed?.keyPoints) ? parsed.keyPoints : [])
      .map((k) => String(k || '').trim().slice(0, 320))
      .filter(Boolean)
      .slice(0, 10),
    actionChecklist: (Array.isArray(parsed?.actionChecklist) ? parsed.actionChecklist : [])
      .map((a) => String(a || '').trim().slice(0, 260))
      .filter(Boolean)
      .slice(0, 8),
    requiredDocuments: (Array.isArray(parsed?.requiredDocuments) ? parsed.requiredDocuments : [])
      .map((d) => String(d || '').trim().slice(0, 160))
      .filter(Boolean)
      .slice(0, 10),
    answerToQuestion: String(parsed?.answerToQuestion || '').slice(0, 600)
  };
}

// GET /api/notices-agent/sources — curated CUSB notice categories & portal shortcuts
router.get('/sources', (req, res) => {
  res.json({
    university: 'Central University of South Bihar (CUSB)',
    officialPortal: 'https://www.cusb.ac.in/',
    categories: NOTICE_CATEGORIES.map(({ id, label, shortLabel, description, seedUrl }) => ({
      id,
      label,
      shortLabel,
      description,
      seedUrl
    }))
  });
});

// POST /api/notices-agent/scan — direct live CUSB page scan (free-tier friendly, no Search Grounding required)
router.post('/scan', aiNoticeLimiter, async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI Notice Agent is not configured yet (missing GEMINI_API_KEY on server).'
    });
  }

  const categoryId = CATEGORY_MAP.has(req.body?.category) ? req.body.category : 'all';
  const focus = typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 160) : '';
  const forceRefresh = Boolean(req.body?.forceRefresh);
  const cat = CATEGORY_MAP.get(categoryId);

  const cacheKey = `${categoryId}::${focus.toLowerCase()}`;
  const cached = scanCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() - cached.ts < SCAN_CACHE_TTL_MS) {
    return res.json({ ...cached.data, cached: true });
  }

  // Try fetching the category page, then fall back to main CUSB homepage
  const urlsToTry = cat.seedUrl === 'https://www.cusb.ac.in/'
    ? ['https://www.cusb.ac.in/']
    : [cat.seedUrl, 'https://www.cusb.ac.in/'];

  let scraped = null;
  for (const targetUrl of urlsToTry) {
    try {
      const resource = await fetchCusbResource(targetUrl, 6500);
      if (!resource.isPdf) {
        const extracted = extractHtmlSignals(resource.buffer.toString('utf8'), resource.finalUrl);
        if (extracted.text.length > 200 || extracted.links.length > 0) {
          scraped = { ...extracted, finalUrl: resource.finalUrl };
          break;
        }
      }
    } catch {
      // Try next candidate URL
    }
  }

  if (!scraped) {
    return res.status(503).json({
      code: 'CUSB_UNREACHABLE',
      error: 'cusb.ac.in did not respond to our server right now (university servers often block or slow down cloud requests). Open cusb.ac.in in your browser, then drop the notice PDF/screenshot or paste its text in the Summarize tab for an instant AI summary.'
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  const linksList = scraped.links
    .slice(0, 35)
    .map((l, idx) => `${idx + 1}. ${l.title} -> ${l.url}`)
    .join('\n');

  const prompt = [
    `Today's date: ${today}.`,
    `Live CUSB page fetched from: ${scraped.finalUrl}`,
    `Category filter: ${cat.label} (${cat.description}).`,
    focus ? `Student focus query: "${focus}". Prioritize notices matching this topic.` : '',
    '',
    'Extract the 5 to 8 most important student notices/updates visible in the fetched CUSB page content and links below. Use ONLY facts present in the fetched page — never invent dates or links.',
    '',
    '--- EXTRACTED NOTICE LINKS ---',
    linksList || '(none)',
    '',
    '--- PAGE TEXT EXCERPT ---',
    scraped.text.slice(0, 14000)
  ].filter(Boolean).join('\n');

  try {
    const response = await generateWithRetry(ai, {
      model: GEMINI_MODEL,
      contents: prompt,
      config: {
        systemInstruction: [
          'You are the CampusConnect CUSB Notice Summary Agent for Central University of South Bihar students.',
          'Extract high-signal notice information (deadlines, exam updates, admissions, academic circulars, required actions) strictly from the fetched cusb.ac.in page content provided.',
          'Return valid JSON strictly matching the response schema.'
        ].join(' '),
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: SCAN_RESPONSE_SCHEMA
      }
    });

    const parsed = parseJsonSafe(response.text, { briefing: '', notices: [] });
    const sources = scraped.links.slice(0, 10);

    const notices = (Array.isArray(parsed.notices) ? parsed.notices : [])
      .slice(0, 10)
      .map((n) => ({
        title: String(n?.title || 'CUSB Notice').slice(0, 220),
        category: String(n?.category || cat.shortLabel).slice(0, 40),
        priority: normalizePriority(n?.priority),
        date: String(n?.date || '').slice(0, 60),
        deadline: String(n?.deadline || '').slice(0, 80),
        whoItAffects: String(n?.whoItAffects || 'CUSB Students').slice(0, 140),
        summary: String(n?.summary || '').slice(0, 800),
        actionItems: (Array.isArray(n?.actionItems) ? n.actionItems : [])
          .map((a) => String(a || '').trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 4),
        sourceUrl: sanitizePublicUrl(n?.sourceUrl || '') || scraped.finalUrl
      }))
      .filter((n) => n.summary);

    const payload = {
      category: categoryId,
      categoryLabel: cat.label,
      focus,
      mode: 'live-page',
      fetchedAt: new Date().toISOString(),
      cached: false,
      briefing: String(parsed.briefing || '').slice(0, 600),
      notices,
      sources
    };

    if (scanCache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = scanCache.keys().next().value;
      if (oldestKey) scanCache.delete(oldestKey);
    }
    scanCache.set(cacheKey, { ts: Date.now(), data: payload });

    return res.json(payload);
  } catch (err) {
    console.error('CUSB notice scan error:', err?.message || err);
    const mapped = classifyGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.error });
  }
});

// POST /api/notices-agent/summarize — free-tier summary from pasted notice text OR direct live cusb.ac.in URL/PDF
router.post('/summarize', aiNoticeLimiter, async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI Notice Agent is not configured yet (missing GEMINI_API_KEY on server).'
    });
  }

  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  const rawText = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 240) : '';

  if (!rawUrl && !rawText) {
    return res.status(400).json({ error: 'Paste a CUSB notice link, paste notice text, or upload a PDF/screenshot.' });
  }
  if (rawText.length > 25000) {
    return res.status(400).json({ error: 'Pasted notice text is too long (maximum 25,000 characters).' });
  }

  let validatedUrl = '';
  if (rawUrl) {
    const check = validateCusbUrl(rawUrl);
    if (!check.ok) return res.status(400).json({ error: check.error });
    validatedUrl = check.url;
  }

  try {
    let response;
    let mode = 'pasted-text';

    if (rawText && !validatedUrl) {
      mode = 'pasted-text';
      const prompt = [
        question ? `Student's specific question: "${question}"\n` : '',
        'Summarize and extract all important details from this CUSB notice text:',
        '',
        rawText
      ].filter(Boolean).join('\n');

      response = await generateWithRetry(ai, {
        model: GEMINI_MODEL,
        contents: prompt,
        config: {
          systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: DEEP_SUMMARY_SCHEMA
        }
      });
    } else {
      let fetched = null;
      try {
        fetched = await fetchCusbResource(validatedUrl, 8000);
      } catch {
        fetched = null;
      }

      if (!fetched) {
        return res.status(503).json({
          code: 'CUSB_UNREACHABLE',
          error: 'cusb.ac.in did not allow direct fetching of this link right now. Download the PDF (or take a screenshot / copy the text) and upload it in "Upload PDF / Image" or "Paste Text" for an instant summary.'
        });
      }

      if (fetched.isPdf) {
        const verifiedMime = detectAllowedNoticeMime(fetched.buffer);
        if (verifiedMime !== 'application/pdf') {
          return res.status(400).json({ error: 'The fetched URL did not return a valid PDF document.' });
        }
        mode = 'live-pdf';
        const pdfPart = {
          inlineData: {
            mimeType: 'application/pdf',
            data: fetched.buffer.toString('base64')
          }
        };
        const textPart = {
          text: [
            `Official CUSB PDF circular fetched from: ${fetched.finalUrl}`,
            question ? `Student's specific question: "${question}"` : '',
            'Read this official CUSB PDF notice thoroughly and extract the TL;DR, affected students, all important dates/deadlines, key rules/fees, step-by-step action checklist, and required documents.'
          ].filter(Boolean).join('\n')
        };

        response = await generateWithRetry(ai, {
          model: GEMINI_MODEL,
          contents: { parts: [pdfPart, textPart] },
          config: {
            systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: DEEP_SUMMARY_SCHEMA
          }
        });
      } else {
        mode = 'live-page';
        const extracted = extractHtmlSignals(fetched.buffer.toString('utf8'), fetched.finalUrl);
        const prompt = [
          `Official CUSB page fetched from: ${fetched.finalUrl}`,
          extracted.pageTitle ? `Page title: ${extracted.pageTitle}` : '',
          question ? `Student's specific question: "${question}"` : '',
          rawText ? `\nAdditional pasted context:\n${rawText.slice(0, 6000)}` : '',
          '\n--- PAGE CONTENT ---',
          extracted.text
        ].filter(Boolean).join('\n');

        response = await generateWithRetry(ai, {
          model: GEMINI_MODEL,
          contents: prompt,
          config: {
            systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: DEEP_SUMMARY_SCHEMA
          }
        });
      }
    }

    const parsed = parseJsonSafe(response.text, {});
    return res.json(formatSummaryResponse(parsed, { mode, sourceUrl: validatedUrl }));
  } catch (err) {
    console.error('CUSB notice summarize error:', err?.message || err);
    const mapped = classifyGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.error });
  }
});

// POST /api/notices-agent/summarize-file — instant free-tier AI extraction from uploaded CUSB PDF or notice screenshot
router.post('/summarize-file', aiNoticeLimiter, uploadNotice.single('file'), async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'AI Notice Agent is not configured yet (missing GEMINI_API_KEY on server).'
    });
  }

  if (!req.file || !req.file.buffer || req.file.buffer.length === 0) {
    return res.status(400).json({ error: 'Please upload a CUSB notice PDF or screenshot image (PNG/JPG/WebP, up to 10 MB).' });
  }

  const mimeType = detectAllowedNoticeMime(req.file.buffer);
  if (!mimeType) {
    return res.status(400).json({ error: 'Unsupported file type. Please upload a PDF circular or PNG/JPG/WebP screenshot.' });
  }

  const question = typeof req.body?.question === 'string' ? req.body.question.trim().slice(0, 240) : '';
  const safeName = String(req.file.originalname || 'notice').replace(/[^\w.\- ()]/g, '_').slice(0, 100);

  try {
    const filePart = {
      inlineData: {
        mimeType,
        data: req.file.buffer.toString('base64')
      }
    };
    const textPart = {
      text: [
        `Uploaded CUSB notice file: ${safeName}`,
        question ? `Student's specific question: "${question}"` : '',
        'Read this CUSB university notice/circular thoroughly and extract the title, category, urgency priority, issued date/reference number, TL;DR, who it affects, all important dates & deadlines, key points/fees/rules, step-by-step student action checklist, and required documents.'
      ].filter(Boolean).join('\n')
    };

    const response = await generateWithRetry(ai, {
      model: GEMINI_MODEL,
      contents: { parts: [filePart, textPart] },
      config: {
        systemInstruction: SUMMARY_SYSTEM_INSTRUCTION,
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: DEEP_SUMMARY_SCHEMA
      }
    });

    const parsed = parseJsonSafe(response.text, {});
    return res.json(formatSummaryResponse(parsed, {
      mode: mimeType === 'application/pdf' ? 'uploaded-pdf' : 'uploaded-image',
      fileName: safeName
    }));
  } catch (err) {
    console.error('CUSB notice file summarize error:', err?.message || err);
    const mapped = classifyGeminiError(err);
    return res.status(mapped.status).json({ error: mapped.error });
  }
});

module.exports = router;
