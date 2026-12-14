const router = require('express').Router();
const dns = require('dns').promises;
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { Type, ThinkingLevel } = require('@google/genai');
const { GEMINI_MODEL, GEMINI_FAST_MODEL, getGeminiClient, classifyGeminiError, generateWithRetry } = require('../utils/gemini');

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
    seedUrl: 'https://www.cusb.ac.in/',
    rssQuery: 'site:cusb.ac.in (notice OR notification OR circular OR exam OR admission OR bulletin OR advertisement)',
    keywords: /notice|notification|circular|exam|admission|cuet|ncet|ph\.?d|fee|hostel|result|schedule|bulletin|advertisement|scholarship|fellowship|office order|recruitment/i
  },
  {
    id: 'exams',
    label: 'Exams & Results',
    shortLabel: 'Exams',
    description: 'Exam schedules, admit cards, form deadlines, results & revaluation notices',
    seedUrl: 'https://www.cusb.ac.in/examination/',
    rssQuery: 'site:cusb.ac.in (examination OR exam OR semester OR result OR "date sheet" OR "admit card" OR revaluation OR viva)',
    keywords: /exam|examination|semester|result|date sheet|schedule|admit card|revaluation|controller|marks|grade|viva|backlog/i
  },
  {
    id: 'admissions',
    label: 'Admissions & CUET',
    shortLabel: 'Admissions',
    description: 'UG/PG/PhD cut-offs, merit lists, counselling schedules & fee submission dates',
    seedUrl: 'https://www.cusb.ac.in/admission/',
    rssQuery: 'site:cusb.ac.in (admission OR CUET OR NCET OR "Ph.D" OR merit OR "cut-off" OR counselling OR bulletin)',
    keywords: /admission|cuet|ncet|ph\.?d|itep|merit|cut-?off|counselling|seat|intake|bulletin|prospectus|registration|fee structure/i
  },
  {
    id: 'academics',
    label: 'Academic & Calendar',
    shortLabel: 'Academics',
    description: 'Academic calendar, semester registration, holidays, timetable & department circulars',
    seedUrl: 'https://www.cusb.ac.in/academics/',
    rssQuery: 'site:cusb.ac.in (academic OR calendar OR circular OR "office order" OR holiday OR timetable OR seminar OR workshop)',
    keywords: /academic|calendar|circular|office order|holiday|timetable|syllabus|course|semester|department|workshop|webinar|convocation|notice/i
  },
  {
    id: 'hostel',
    label: 'Hostels & Scholarships',
    shortLabel: 'Hostel',
    description: 'Hostel allotment lists, mess fees, fellowship & scholarship circulars',
    seedUrl: 'https://www.cusb.ac.in/',
    rssQuery: 'site:cusb.ac.in (hostel OR scholarship OR fellowship OR "fee structure" OR sports OR NSS OR welfare)',
    keywords: /hostel|mess|allotment|scholarship|fellowship|stipend|fee|welfare|sports|nss|student|anti-?ragging/i
  },
  {
    id: 'recruitment',
    label: 'Jobs & Tenders',
    shortLabel: 'Jobs',
    description: 'Faculty, non-teaching, project staff recruitment, walk-in interviews & fellowships',
    seedUrl: 'https://www.cusb.ac.in/',
    rssQuery: 'site:cusb.ac.in (recruitment OR advertisement OR "walk-in" OR interview OR JRF OR "research associate" OR tender)',
    keywords: /recruitment|advertisement|post of|walk-?in|interview|jrf|junior research|research associate|project|faculty|non-teaching|vacancy|tender/i
  }
];

const CATEGORY_MAP = new Map(NOTICE_CATEGORIES.map((c) => [c.id, c]));

// Persistent disk cache for category scans — renewed automatically every 7 days
const RENEW_INTERVAL_DAYS = 7;
const DISK_CACHE_TTL_MS = RENEW_INTERVAL_DAYS * 24 * 60 * 60 * 1000;
const RENEW_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000; // Check every 6 hours for expired 7-day entries
const PRIMARY_DATA_DIR = path.resolve(__dirname, '..', 'data');
const PRIMARY_CACHE_FILE = path.join(PRIMARY_DATA_DIR, 'notices-cache.json');
const FALLBACK_CACHE_FILE = path.join(os.tmpdir(), 'campusconnect-notices-cache.json');

// Bounded in-memory cache for custom focus-filtered queries (10 min TTL)
const focusScanCache = new Map();
const FOCUS_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_FOCUS_CACHE_ENTRIES = 40;

// Persistent category cache loaded into memory from disk & synced back atomically
const diskCategoryCache = new Map(); // categoryId -> { ts, expiresAt, data }
// Single-flight deduplication so concurrent requests share one Gemini scan
const inFlightScans = new Map();
let activeCacheFile = PRIMARY_CACHE_FILE;

function isDiskEntryFresh(entry) {
  return Boolean(
    entry &&
    typeof entry.ts === 'number' &&
    entry.data &&
    Array.isArray(entry.data.notices) &&
    entry.data.notices.length > 0 &&
    Date.now() - entry.ts < DISK_CACHE_TTL_MS
  );
}

function loadDiskCacheFromFile() {
  const candidates = [PRIMARY_CACHE_FILE, FALLBACK_CACHE_FILE];
  for (const filePath of candidates) {
    try {
      if (!fs.existsSync(filePath)) continue;
      const raw = fs.readFileSync(filePath, 'utf8');
      if (!raw || raw.length > 5 * 1024 * 1024) continue;
      const parsed = JSON.parse(raw);
      const categoriesObj = parsed && typeof parsed.categories === 'object' ? parsed.categories : null;
      if (!categoriesObj) continue;

      let loadedCount = 0;
      for (const [catId, entry] of Object.entries(categoriesObj)) {
        if (!CATEGORY_MAP.has(catId)) continue;
        if (!entry || typeof entry.ts !== 'number' || !entry.data || !Array.isArray(entry.data.notices)) continue;
        diskCategoryCache.set(catId, {
          ts: entry.ts,
          expiresAt: entry.expiresAt || new Date(entry.ts + DISK_CACHE_TTL_MS).toISOString(),
          data: entry.data
        });
        loadedCount++;
      }
      if (loadedCount > 0) {
        activeCacheFile = filePath;
        return loadedCount;
      }
    } catch (err) {
      console.warn(`⚠️ Could not read notices disk cache (${path.basename(filePath)}):`, err.message);
    }
  }
  return 0;
}

function saveDiskCacheToFile() {
  const categories = {};
  for (const [catId, entry] of diskCategoryCache.entries()) {
    if (!CATEGORY_MAP.has(catId)) continue;
    categories[catId] = {
      ts: entry.ts,
      expiresAt: entry.expiresAt,
      data: entry.data
    };
  }
  const serialized = JSON.stringify({
    version: 1,
    renewIntervalDays: RENEW_INTERVAL_DAYS,
    savedAt: new Date().toISOString(),
    categories
  }, null, 2);

  const targets = [PRIMARY_CACHE_FILE, FALLBACK_CACHE_FILE];
  for (const targetFile of targets) {
    try {
      const dir = path.dirname(targetFile);
      fs.mkdirSync(dir, { recursive: true });
      const tmpFile = `${targetFile}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmpFile, serialized, { encoding: 'utf8', mode: 0o644 });
      fs.renameSync(tmpFile, targetFile);
      activeCacheFile = targetFile;
      return true;
    } catch (err) {
      console.warn(`⚠️ Could not write notices disk cache (${path.basename(targetFile)}):`, err.message);
    }
  }
  return false;
}

function attachCacheMetadata(entry, fromCache) {
  const nextRenewalAt = entry.expiresAt || new Date(entry.ts + DISK_CACHE_TTL_MS).toISOString();
  return {
    ...entry.data,
    cached: fromCache,
    savedOnDisk: true,
    renewIntervalDays: RENEW_INTERVAL_DAYS,
    nextRenewalAt
  };
}

// Hydrate preloaded notices from disk immediately at module load
loadDiskCacheFromFile();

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

const GENERIC_NAV_TITLES = /^(faculty|about us|contact us|home|gallery|editorial board members|sitemap|alumni|library|administration|iqac|naac|nirf|rti|disclaimer|privacy policy)$/i;

function parseGoogleRssItems(xml) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let m;
  while ((m = itemRegex.exec(xml)) !== null) {
    const block = m[1];
    const rawTitle = (block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '');
    const title = decodeHtmlEntities(rawTitle)
      .replace(/\s*[-–|]\s*Central University of South Bihar.*$/i, '')
      .replace(/\s*[-–|]\s*CUSB.*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    const rawLink = (block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] || '').replace(/<!\[CDATA\[|\]\]>/g, '').trim();
    const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] || '').trim();
    const url = sanitizePublicUrl(rawLink);
    if (!title || title.length < 6 || GENERIC_NAV_TITLES.test(title) || !url) continue;
    const ts = Date.parse(pubDate) || 0;
    const formattedDate = ts ? new Date(ts).toISOString().slice(0, 10) : '';
    items.push({ title: title.slice(0, 220), url, pubDate: formattedDate, ts });
  }
  return items;
}

// Fetches indexed official site:cusb.ac.in notices via Google News India RSS (hardcoded host, zero SSRF, free tier).
async function fetchIndexedCusbNotices(cat, focus) {
  const queries = [];
  if (focus) {
    queries.push(`site:cusb.ac.in ${focus}`);
  }
  queries.push(cat.rssQuery || 'site:cusb.ac.in');
  if (cat.id !== 'all') {
    queries.push('site:cusb.ac.in');
  }

  const results = await Promise.allSettled(
    queries.map(async (q) => {
      const feedUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-IN&gl=IN&ceid=IN:en`;
      const res = await fetch(feedUrl, {
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; CampusConnectNoticeAgent/1.0)' },
        signal: AbortSignal.timeout(7000)
      });
      if (!res.ok) return [];
      const buf = await readLimitedBuffer(res, 1.5 * 1024 * 1024);
      return parseGoogleRssItems(buf.toString('utf8'));
    })
  );

  const seen = new Set();
  const merged = [];
  for (const r of results) {
    if (r.status !== 'fulfilled') continue;
    for (const item of r.value) {
      const key = item.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  }

  const focusWords = focus
    ? focus.toLowerCase().split(/\s+/).filter((w) => w.length >= 2)
    : [];
  const now = Date.now();
  const oneYearMs = 365 * 24 * 60 * 60 * 1000;

  const scored = merged.map((item) => {
    let score = 0;
    const lower = item.title.toLowerCase();
    // Strong boost for recency (especially 2026 notices)
    if (item.ts > 0) {
      const age = Math.max(0, now - item.ts);
      score += age < 90 * 24 * 60 * 60 * 1000 ? 40 : age < oneYearMs ? 25 : 5;
    }
    if (/2026|2027/.test(item.title)) score += 22;
    if (cat.keywords && cat.keywords.test(item.title)) score += 25;
    for (const w of focusWords) {
      if (lower.includes(w)) score += 30;
    }
    return { ...item, score };
  });

  scored.sort((a, b) => (b.score - a.score) || (b.ts - a.ts));
  return scored.slice(0, 28);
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
          sourceId: { type: Type.INTEGER, description: 'The item number (1-based index) from the provided notice list.' }
        },
        required: ['title', 'category', 'priority', 'summary', 'sourceId']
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

async function performLiveScan(categoryId, focus = '') {
  const ai = getGeminiClient();
  if (!ai) {
    const err = new Error('AI Notice Agent is not configured yet (missing GEMINI_API_KEY on server).');
    err.status = 503;
    throw err;
  }

  const cat = CATEGORY_MAP.get(categoryId) || CATEGORY_MAP.get('all');

  // Run fast direct cusb.ac.in fetch (2.5s budget) and live site:cusb.ac.in index fetch in parallel
  // so cloud hosts (Render/GCP) never stall waiting on geo-blocked timeouts.
  const [directRes, indexedRes] = await Promise.allSettled([
    (async () => {
      const resource = await fetchCusbResource(cat.seedUrl, 2500);
      if (resource.isPdf) return null;
      const extracted = extractHtmlSignals(resource.buffer.toString('utf8'), resource.finalUrl);
      if (extracted.text.length > 200 || extracted.links.length > 0) {
        return { ...extracted, finalUrl: resource.finalUrl };
      }
      return null;
    })(),
    fetchIndexedCusbNotices(cat, focus)
  ]);

  const scraped = directRes.status === 'fulfilled' ? directRes.value : null;
  const indexedItems = indexedRes.status === 'fulfilled' && Array.isArray(indexedRes.value) ? indexedRes.value : [];

  if (!scraped && indexedItems.length === 0) {
    const err = new Error('Could not reach cusb.ac.in or its notice index right now. Open cusb.ac.in in your browser, then drop the notice PDF/screenshot or paste its text in the Summarize tab for an instant AI summary.');
    err.status = 503;
    err.code = 'CUSB_UNREACHABLE';
    throw err;
  }

  const today = new Date().toISOString().slice(0, 10);
  const mode = scraped ? 'live-page' : 'indexed-cusb';
  const sourceList = scraped
    ? scraped.links.slice(0, 25).map((l) => ({ title: l.title, url: l.url, pubDate: '' }))
    : indexedItems.slice(0, 22);

  const prompt = scraped
    ? [
        `Today's date: ${today}.`,
        `Live CUSB page fetched from: ${scraped.finalUrl}`,
        `Category filter: ${cat.label} (${cat.description}).`,
        focus ? `Student focus query: "${focus}". Prioritize notices matching this topic.` : '',
        '',
        'Extract the 5 to 7 most important student notices/updates visible in the fetched CUSB page content and numbered links below. Set sourceId to the matching link number (or 0 if none). Never invent dates.',
        '',
        '--- NUMBERED NOTICE LINKS ---',
        sourceList.map((l, idx) => `${idx + 1}. ${l.title}`).join('\n') || '(none)',
        '',
        '--- PAGE TEXT EXCERPT ---',
        scraped.text.slice(0, 10000)
      ].filter(Boolean).join('\n')
    : [
        `Today's date: ${today}.`,
        `Category filter: ${cat.label} (${cat.description}).`,
        focus ? `Student focus query: "${focus}". Prioritize notices matching this topic.` : '',
        '',
        'Below are real, indexed official notices & pages directly from cusb.ac.in (Central University of South Bihar, Gaya).',
        'Pick the 5 to 6 most important, relevant notices for CUSB students in this category (preferring the most recent 2026 notices).',
        'For each picked notice, set sourceId to its exact item number below, write a crisp 1-2 sentence summary and up to 2 practical next steps based strictly on its official title/context, preserve its exact date, and leave deadline empty if not explicitly stated.',
        '',
        '--- OFFICIAL INDEXED CUSB.AC.IN NOTICES ---',
        sourceList
          .map((item, idx) => `${idx + 1}. [${item.pubDate || 'Date N/A'}] ${item.title}`)
          .join('\n')
      ].filter(Boolean).join('\n');

  const response = await generateWithRetry(ai, {
    model: GEMINI_FAST_MODEL,
    contents: prompt,
    config: {
      systemInstruction: [
        'You are the CampusConnect CUSB Notice Summary Agent for Central University of South Bihar students.',
        'Extract high-signal notice information strictly from the numbered official cusb.ac.in items provided.',
        'Keep summaries brief and factual. Never invent deadlines, fees, or dates.',
        'Return valid JSON strictly matching the response schema.'
      ].join(' '),
      responseMimeType: 'application/json',
      responseSchema: SCAN_RESPONSE_SCHEMA
    }
  });

  const parsed = parseJsonSafe(response.text, { briefing: '', notices: [] });
  const sources = sourceList.slice(0, 10).map((i) => ({ title: i.title, url: i.url }));

  const notices = (Array.isArray(parsed.notices) ? parsed.notices : [])
    .slice(0, 10)
    .map((n) => {
      const sid = Number(n?.sourceId);
      const matchedSource = Number.isInteger(sid) && sid >= 1 && sid <= sourceList.length
        ? sourceList[sid - 1]
        : null;
      return {
        title: String(n?.title || matchedSource?.title || 'CUSB Notice').slice(0, 220),
        category: String(n?.category || cat.shortLabel).slice(0, 40),
        priority: normalizePriority(n?.priority),
        date: String(n?.date || matchedSource?.pubDate || '').slice(0, 60),
        deadline: String(n?.deadline || '').slice(0, 80),
        whoItAffects: String(n?.whoItAffects || 'CUSB Students').slice(0, 140),
        summary: String(n?.summary || '').slice(0, 800),
        actionItems: (Array.isArray(n?.actionItems) ? n.actionItems : [])
          .map((a) => String(a || '').trim().slice(0, 200))
          .filter(Boolean)
          .slice(0, 4),
        sourceUrl: sanitizePublicUrl(matchedSource?.url || '') || (scraped ? scraped.finalUrl : cat.seedUrl)
      };
    })
    .filter((n) => n.summary);

  const nowTs = Date.now();
  const payload = {
    category: cat.id,
    categoryLabel: cat.label,
    focus,
    mode,
    fetchedAt: new Date(nowTs).toISOString(),
    cached: false,
    briefing: String(parsed.briefing || '').slice(0, 600),
    notices,
    sources
  };

  if (!focus) {
    const entry = {
      ts: nowTs,
      expiresAt: new Date(nowTs + DISK_CACHE_TTL_MS).toISOString(),
      data: payload
    };
    diskCategoryCache.set(cat.id, entry);
    saveDiskCacheToFile();
    return attachCacheMetadata(entry, false);
  }

  const focusKey = `${cat.id}::${focus.toLowerCase()}`;
  if (focusScanCache.size >= MAX_FOCUS_CACHE_ENTRIES) {
    const oldestKey = focusScanCache.keys().next().value;
    if (oldestKey) focusScanCache.delete(oldestKey);
  }
  focusScanCache.set(focusKey, { ts: nowTs, data: payload });
  return { ...payload, savedOnDisk: false, renewIntervalDays: RENEW_INTERVAL_DAYS };
}

async function runSingleFlightScan(categoryId, focus = '') {
  const flightKey = `${categoryId}::${focus.toLowerCase()}`;
  if (inFlightScans.has(flightKey)) {
    return inFlightScans.get(flightKey);
  }
  const promise = performLiveScan(categoryId, focus).finally(() => {
    inFlightScans.delete(flightKey);
  });
  inFlightScans.set(flightKey, promise);
  return promise;
}

let renewalJobRunning = false;

async function renewExpiredCategoriesInBackground(options = {}) {
  if (renewalJobRunning) return { skipped: true };
  if (!getGeminiClient()) return { skipped: true, reason: 'missing-key' };

  const forceAll = Boolean(options.forceAll);
  renewalJobRunning = true;
  const renewed = [];
  try {
    for (const cat of NOTICE_CATEGORIES) {
      const existing = diskCategoryCache.get(cat.id);
      if (!forceAll && isDiskEntryFresh(existing)) continue;
      try {
        await runSingleFlightScan(cat.id, '');
        renewed.push(cat.id);
        // Polite spacing between categories to stay safely within free-tier RPM limits
        await new Promise((r) => setTimeout(r, 1500));
      } catch (err) {
        console.warn(`⚠️ Background notice renewal failed for "${cat.id}":`, err?.message || err);
        if (err?.status === 429) break;
      }
    }
    if (renewed.length > 0) {
      console.log(`✅ Renewed & saved CUSB notices on disk (${path.basename(activeCacheFile)}): ${renewed.join(', ')}`);
    }
    return { renewed };
  } finally {
    renewalJobRunning = false;
  }
}

// Schedule automatic preloading on startup + periodic 7-day renewal check (non-blocking)
if (process.env.DISABLE_NOTICE_AUTO_PRELOAD !== '1') {
  setTimeout(() => {
    renewExpiredCategoriesInBackground().catch(() => {});
  }, 4000).unref();

  setInterval(() => {
    renewExpiredCategoriesInBackground().catch(() => {});
  }, RENEW_CHECK_INTERVAL_MS).unref();
}

// GET /api/notices-agent/sources — curated CUSB notice categories, cache status & portal shortcuts
router.get('/sources', (req, res) => {
  res.json({
    university: 'Central University of South Bihar (CUSB)',
    officialPortal: 'https://www.cusb.ac.in/',
    renewIntervalDays: RENEW_INTERVAL_DAYS,
    categories: NOTICE_CATEGORIES.map(({ id, label, shortLabel, description, seedUrl }) => {
      const entry = diskCategoryCache.get(id);
      return {
        id,
        label,
        shortLabel,
        description,
        seedUrl,
        preloaded: isDiskEntryFresh(entry),
        fetchedAt: entry?.data?.fetchedAt || null,
        nextRenewalAt: entry?.expiresAt || null
      };
    })
  });
});

// GET /api/notices-agent/preloaded — instant disk-cached notices (auto-renews every 7 days)
router.get('/preloaded', async (req, res) => {
  const rawCat = typeof req.query?.category === 'string' ? req.query.category.trim() : 'all';
  const categoryId = CATEGORY_MAP.has(rawCat) ? rawCat : 'all';

  const existing = diskCategoryCache.get(categoryId);
  if (isDiskEntryFresh(existing)) {
    return res.json(attachCacheMetadata(existing, true));
  }

  // If expired or missing, renew on demand (protected by rate limiter)
  return aiNoticeLimiter(req, res, async () => {
    try {
      const fresh = await runSingleFlightScan(categoryId, '');
      return res.json(fresh);
    } catch (err) {
      // Gracefully serve last saved disk notices if temporary renewal fails
      if (existing?.data?.notices?.length > 0) {
        return res.json({ ...attachCacheMetadata(existing, true), staleFallback: true });
      }
      if (err?.status && err?.message) {
        return res.status(err.status).json({ code: err.code || undefined, error: err.message });
      }
      console.error('CUSB preloaded notice error:', err?.message || err);
      const mapped = classifyGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });
});

// POST /api/notices-agent/scan — live CUSB scan (serves 7-day disk cache unless focus filter or forceRefresh)
router.post('/scan', async (req, res) => {
  const categoryId = CATEGORY_MAP.has(req.body?.category) ? req.body.category : 'all';
  const focus = typeof req.body?.focus === 'string' ? req.body.focus.trim().slice(0, 160) : '';
  const forceRefresh = Boolean(req.body?.forceRefresh);

  if (!focus && !forceRefresh) {
    const existing = diskCategoryCache.get(categoryId);
    if (isDiskEntryFresh(existing)) {
      return res.json(attachCacheMetadata(existing, true));
    }
  } else if (focus && !forceRefresh) {
    const focusKey = `${categoryId}::${focus.toLowerCase()}`;
    const cachedFocus = focusScanCache.get(focusKey);
    if (cachedFocus && Date.now() - cachedFocus.ts < FOCUS_CACHE_TTL_MS) {
      return res.json({ ...cachedFocus.data, cached: true, savedOnDisk: false, renewIntervalDays: RENEW_INTERVAL_DAYS });
    }
  }

  return aiNoticeLimiter(req, res, async () => {
    try {
      const payload = await runSingleFlightScan(categoryId, focus);
      return res.json(payload);
    } catch (err) {
      // If a non-forced category load fails, fall back to saved disk notices if available
      if (!focus && !forceRefresh) {
        const stale = diskCategoryCache.get(categoryId);
        if (stale?.data?.notices?.length > 0) {
          return res.json({ ...attachCacheMetadata(stale, true), staleFallback: true });
        }
      }
      if (err?.status && err?.message) {
        return res.status(err.status).json({ code: err.code || undefined, error: err.message });
      }
      console.error('CUSB notice scan error:', err?.message || err);
      const mapped = classifyGeminiError(err);
      return res.status(mapped.status).json({ error: mapped.error });
    }
  });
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

router.renewExpiredCategories = renewExpiredCategoriesInBackground;

module.exports = router;
