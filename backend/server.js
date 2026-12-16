require('dotenv').config();
// Atlas uses DNS SRV records — some Windows/ISP resolvers refuse them, so
// default Node to public DNS (override with DNS_SERVERS="1.1.1.1,8.8.8.8").
const dns = require('dns');
dns.setServers((process.env.DNS_SERVERS || '8.8.8.8,1.1.1.1').split(',').map((s) => s.trim()));
const express = require('express');
// Patches Express 4 to forward async route errors to the error handler.
// Without this, one rejected promise (e.g. a malformed ObjectId in a URL)
// becomes an unhandled rejection and kills the whole process.
require('express-async-errors');
const http = require('http');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const { Server } = require('socket.io');

const crypto = require('crypto');

if (!process.env.JWT_SECRET) {
  console.warn('⚠️ Missing JWT_SECRET — generating ephemeral secret for this session');
  process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');
} else if (process.env.JWT_SECRET.length < 32) {
  console.warn('⚠️ JWT_SECRET is shorter than 32 characters; consider using a longer secret.');
}

const app = express();
const server = http.createServer(app);
const allowedOrigins = process.env.CLIENT_URL
  ? process.env.CLIENT_URL.split(',').map((s) => s.trim()).filter(Boolean)
  : true;
const io = new Server(server, { cors: { origin: allowedOrigins, methods: ['GET', 'POST'] } });

// Behind Render/Railway/Heroku proxies — required for correct IPs in rate limiting
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(helmet({
  frameguard: false,
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'frame-ancestors': null,
      'upgrade-insecure-requests': null,
      // Our pages load photos from Cloudinary — the default img-src 'self'
      // silently blocks every avatar site-wide (broken-image icons).
      'img-src': ["'self'", 'data:', 'blob:', 'https://res.cloudinary.com'],
      // Allow same-origin and blob iframes/objects/workers so both native and
      // pdf.js viewers render streamed PYQs and DM attachments cleanly.
      'frame-src': ["'self'", 'blob:'],
      'object-src': ["'self'", 'blob:'],
      'worker-src': ["'self'", 'blob:'],
      // The download button fetches file bytes from Cloudinary (restores the
      // real filename via blob). Without this, fetch() is refused and
      // downloads fall back to extensionless direct links.
      'connect-src': ["'self'", 'https://res.cloudinary.com', 'https://fonts.googleapis.com', 'https://fonts.gstatic.com'],
      // Allows ONLY our tiny theme-boot script in index.html (exact hash —
      // nothing else inline can run).
      'script-src': ["'self'", "'sha256-+b0hIA56MLrkgHq+7JqSlZlF1cYTQTVEETZn7zAhS4s='"]
    }
  }
}));
app.use(require('compression')());
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '1mb' }));
if (process.env.NODE_ENV !== 'production') app.use(morgan('dev'));
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), { maxAge: '7d' }));

// Global API limiter (DDoS/accidental-loop protection)
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, max: 600 }));
// Stricter limiter on auth (brute-force protection)
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, message: { error: 'Too many attempts — try again in 15 minutes.' } });

mongoose.set('bufferCommands', false);
async function connectDB() {
  if (!process.env.MONGO_URI) {
    console.warn('⚠️ MONGO_URI not set — running with offline database fallback');
    return;
  }
  try {
    await mongoose.connect(process.env.MONGO_URI, {
      family: 4,
      serverSelectionTimeoutMS: 5000,
      maxPoolSize: 20,
      minPoolSize: 2,
      socketTimeoutMS: 30000
    });
    console.log('✅ MongoDB connected');
    // Upgrade existing 48h TTL index on chatmessages to 30 days (2,592,000s) seamlessly
    try {
      await mongoose.connection.db.command({
        collMod: 'chatmessages',
        index: { keyPattern: { createdAt: 1 }, expireAfterSeconds: 60 * 60 * 24 * 30 }
      });
    } catch {
      // Collection or index may not exist yet; Mongoose will create it with 30-day TTL.
    }
  } catch (e) {
    console.warn(`⚠️ MongoDB not connected — some features may not work (${e.message})`);
  }
}
connectDB();

require('./models/User');
require('./models/Discussion');
require('./models/Chat');
require('./models/PYQ');
require('./models/Teacher');
require('./models/Exam');
require('./models/Confession');
require('./models/SavedItem');
const User = require('./models/User');
const { getUserStatus } = require('./middleware/auth');
const { containsAbuse } = require('./utils/profanity');
const { createBucket } = require('./utils/rateLimit');
const { THIRTY_DAYS_SEC, ChatMessage, Conversation, DirectMessage, Notification } = require('./models/Chat');

// Overload guards: HTTP limiter above doesn't cover Socket.io, so:
// - max 30 socket connections/min per IP (reconnect storms)
// - max 5 chat/DM sends per 10s per user (spam floods)
// - max 25 reactions/votes per 10s per user
const connBucket = createBucket({ max: 30, windowMs: 60 * 1000 });
const msgBucket = createBucket({ max: 5, windowMs: 10 * 1000 });
const interactBucket = createBucket({ max: 25, windowMs: 10 * 1000 });
const ALLOWED_REACTIONS = new Set(['👍', '🔥', '😂', '❤️', '😮', '🎉']);
// Copy-paste guard: identical message from the same user within 30s is spam
const lastChat = new Map(); // username -> { text, at }
// Live online presence: username -> Set<socketId>
const onlineUsers = new Map();

function broadcastPresence() {
  const users = Array.from(onlineUsers.keys()).sort((a, b) => a.localeCompare(b));
  io.emit('chat presence', { users, count: users.length });
}

function extractMentions(text, sender) {
  const found = new Set();
  const rx = /(?:^|[\s(])@([a-zA-Z0-9_]{3,20})\b/g;
  let m;
  while ((m = rx.exec(String(text || ''))) !== null && found.size < 5) {
    const handle = m[1];
    if (handle.toLowerCase() !== String(sender || '').toLowerCase()) found.add(handle);
  }
  return Array.from(found);
}

async function resolveAndNotifyMentions(handles, sender, refId, previewText) {
  if (!handles.length || mongoose.connection.readyState !== 1) return [];
  const rxList = handles.map((h) => new RegExp(`^${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'));
  const users = await User.find({ username: { $in: rxList }, isBanned: { $ne: true } })
    .select('username')
    .lean();
  const verified = users.map((u) => u.username).filter((u) => u !== sender);
  if (!verified.length) return [];
  const snippet = String(previewText || '').slice(0, 70);
  await Promise.all(
    verified.map((recipient) =>
      Notification.create({
        recipient,
        type: 'mention',
        fromUser: sender,
        refId: String(refId || ''),
        text: `${sender} tagged you in Live Chat: "${snippet}"`
      }).then((n) => io.to(`user:${recipient}`).emit('notification', n)).catch(() => {})
    )
  );
  return verified;
}

app.get('/api/health', (req, res) => res.json({
  ok: true,
  brand: 'CampusConnect',
  db: mongoose.connection.readyState === 1 ? 'up' : 'down',
  uptime: Math.round(process.uptime())
}));
app.use('/api/auth', authLimiter, require('./routes/auth'));
app.use('/api/discussions', require('./routes/discussions')(io));
app.use('/api/pyq', require('./routes/pyq'));
app.use('/api/profile', require('./routes/profile'));
app.use('/api/dms', require('./routes/dms'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api/teachers', require('./routes/teachers'));
app.use('/api/exams', require('./routes/exams'));
app.use('/api/confessions', require('./routes/confessions'));
app.use('/api/search', require('./routes/search'));
app.use('/api/saved', require('./routes/saved'));
app.use('/api/chat', require('./routes/chat'));
app.use('/api/notices-agent', require('./routes/noticesAgent'));

// Unknown /api route → JSON (not the SPA fallback below)
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// Resolve canonical public origin safely (prefer explicit SITE_URL or Render's live URL)
function getPublicSiteOrigin() {
  const raw = process.env.SITE_URL || process.env.RENDER_EXTERNAL_URL || process.env.APP_URL || 'https://campusconnect-mlfb.onrender.com';
  return String(raw).replace(/\/+$/, '');
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const ROUTE_SEO_META = {
  '/': {
    title: 'CampusConnect — CUSB Student Hub, PYQs & Notices AI',
    description: 'Explore CUSB notices AI summaries, previous year question papers (PYQs), exam countdowns, teacher reviews, live chat & anonymous confessions.'
  },
  '/notices': {
    title: 'CUSB Notices AI — Live cusb.ac.in Updates & Summaries | CampusConnect',
    description: 'Browse preloaded cusb.ac.in circulars and extract exam deadlines, action steps, and summaries from CUSB PDFs and screenshots with AI.'
  },
  '/pyq': {
    title: 'CUSB PYQ Bank — Previous Year Question Papers | CampusConnect',
    description: 'Download and browse Central University of South Bihar (CUSB) previous year question papers by branch, subject, semester, and year.'
  },
  '/discussions': {
    title: 'Campus Queries — CUSB Student Q&A | CampusConnect',
    description: 'Ask campus doubts, read senior answers, and upvote the best academic and hostel solutions on CampusConnect.'
  },
  '/confessions': {
    title: 'Anonymous Campus Confessions & Discussions | CampusConnect',
    description: 'Read and share 100% anonymous campus confessions, college vents, and open student discussions without logging in.'
  },
  '/teachers': {
    title: 'CUSB Teacher Ratings & Reviews | CampusConnect',
    description: 'Read verified student ratings, grading insights, and shared study notes for Central University of South Bihar faculty.'
  },
  '/exams': {
    title: 'Exam Countdowns — Track Upcoming CUSB Exams | CampusConnect',
    description: 'Track official semester exam countdowns and save up to two personal exam timers on CampusConnect.'
  },
  '/chat': {
    title: 'Live Campus Chat | CampusConnect',
    description: 'Join real-time campus group chat, quick polls, and live discussions with CUSB students.'
  },
  '/privacy': {
    title: 'Privacy Policy | CampusConnect',
    description: 'Read how CampusConnect handles student accounts, anonymous confessions, and data privacy.'
  }
};

const NOINDEX_PREFIXES = ['/auth', '/admin', '/dms', '/profile', '/saved'];

// Dynamic robots.txt aligned with the live origin
app.get('/robots.txt', (req, res) => {
  const base = getPublicSiteOrigin();
  res.type('text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.send([
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /dms',
    'Disallow: /profile',
    'Disallow: /auth',
    'Disallow: /saved',
    '',
    `Sitemap: ${base}/sitemap.xml`
  ].join('\n'));
});

// Dynamic sitemap for Google: static pages + fresh public content
// (teachers). Must sit BEFORE the static/SPA serving below.
app.get('/sitemap.xml', async (req, res) => {
  try {
    const base = getPublicSiteOrigin();
    const { Teacher } = require('./models/Teacher');
    const today = new Date().toISOString().split('T')[0];
    let ts = [];
    if (mongoose.connection.readyState === 1) {
      ts = await Teacher.find().sort({ updatedAt: -1 }).limit(200).select('_id updatedAt').lean();
    }
    const coreRoutes = [
      { path: '/', changefreq: 'daily', priority: '1.0' },
      { path: '/notices', changefreq: 'daily', priority: '0.9' },
      { path: '/pyq', changefreq: 'daily', priority: '0.9' },
      { path: '/discussions', changefreq: 'daily', priority: '0.8' },
      { path: '/confessions', changefreq: 'daily', priority: '0.8' },
      { path: '/teachers', changefreq: 'weekly', priority: '0.8' },
      { path: '/exams', changefreq: 'weekly', priority: '0.8' },
      { path: '/chat', changefreq: 'daily', priority: '0.7' },
      { path: '/privacy', changefreq: 'monthly', priority: '0.4' }
    ];
    const urls = coreRoutes
      .map((r) => `  <url><loc>${base}${r.path}</loc><lastmod>${today}</lastmod><changefreq>${r.changefreq}</changefreq><priority>${r.priority}</priority></url>`)
      .join('\n');
    const tUrls = ts
      .map((t) => `  <url><loc>${base}/teachers/${t._id}</loc><lastmod>${t.updatedAt.toISOString().split('T')[0]}</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>`)
      .join('\n');
    res.header('Content-Type', 'application/xml; charset=utf-8');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}${tUrls ? `\n${tUrls}` : ''}\n</urlset>`);
  } catch (e) {
    res.status(500).send('sitemap unavailable');
  }
});
// Split deploy (Vercel frontend + this API) also works — same-origin /api is
// used automatically when no VITE_SERVER_URL is set.
const webDist = path.join(__dirname, '..', 'frontend', 'dist');
const distIndexPath = path.join(webDist, 'index.html');
if (fs.existsSync(distIndexPath)) {
  const indexTemplate = fs.readFileSync(distIndexPath, 'utf8');

  // Hashed Vite bundles in /assets can safely cache for 1 year (immutable).
  // index.html must NEVER cache so deployments take effect immediately.
  app.use('/assets', express.static(path.join(webDist, 'assets'), {
    maxAge: '1y',
    immutable: true
  }));
  app.use(express.static(webDist, {
    index: false,
    maxAge: '1h',
    setHeaders: (res, filePath) => {
      if (
        filePath.endsWith('index.html') ||
        filePath.endsWith('sw.js') ||
        filePath.endsWith('registerSW.js') ||
        filePath.endsWith('manifest.webmanifest')
      ) {
        res.setHeader('Cache-Control', 'no-cache');
      }
      if (filePath.endsWith('.webmanifest')) {
        res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      }
    }
  }));

  app.get(/^\/(?!api|uploads|socket\.io|assets).*/, (req, res) => {
    const cleanPath = (req.path || '/').replace(/\/+$/, '') || '/';
    const base = getPublicSiteOrigin();
    const isNoindex = NOINDEX_PREFIXES.some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`));
    const routeMeta = ROUTE_SEO_META[cleanPath] || (cleanPath.startsWith('/teachers/')
      ? {
          title: 'Teacher Profile & Ratings | CampusConnect',
          description: 'Read CUSB student ratings, course reviews, and shared previous year notes on CampusConnect.'
        }
      : ROUTE_SEO_META['/']);

    const canonicalUrl = `${base}${cleanPath === '/' ? '/' : cleanPath}`;
    const ogImageUrl = `${base}/og-image.jpg`;
    const robotsValue = isNoindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large, max-snippet:-1';

    let html = indexTemplate
      .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(routeMeta.title)}</title>`)
      .replace(/<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i, `<meta name="description" content="${escapeHtmlAttr(routeMeta.description)}" />`)
      .replace(/<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i, `<meta name="robots" content="${robotsValue}" />`)
      .replace(/<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i, `<link rel="canonical" href="${escapeHtmlAttr(canonicalUrl)}" />`)
      .replace(/<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:title" content="${escapeHtmlAttr(routeMeta.title)}" />`)
      .replace(/<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:description" content="${escapeHtmlAttr(routeMeta.description)}" />`)
      .replace(/<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:url" content="${escapeHtmlAttr(canonicalUrl)}" />`)
      .replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i, `<meta property="og:image" content="${escapeHtmlAttr(ogImageUrl)}" />`)
      .replace(/<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:title" content="${escapeHtmlAttr(routeMeta.title)}" />`)
      .replace(/<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:description" content="${escapeHtmlAttr(routeMeta.description)}" />`)
      .replace(/<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i, `<meta name="twitter:image" content="${escapeHtmlAttr(ogImageUrl)}" />`);

    res.setHeader('Cache-Control', 'no-cache');
    res.type('text/html; charset=utf-8');
    return res.send(html);
  });
}

// Offline database fallback middleware — returns empty responses cleanly instead of hanging/500s
app.use((err, req, res, next) => {
  if (err && (
    err.name === 'MongooseError' ||
    err.name === 'MongoNetworkError' ||
    err.name === 'MongoServerSelectionError' ||
    (err.message && (err.message.includes('buffering timed out') || err.message.includes('Client must be connected')))
  )) {
    console.warn('[AI Studio] Database offline — returning mock empty response');
    if (req.method === 'GET') {
      if (req.path === '/api/pyq/meta') return res.json({ branches: [], subjects: [], years: [] });
      if (req.path === '/api/admin/stats') return res.json({ userCount: 0, discussionCount: 0, pyqCount: 0, chatMessageCount: 0 });
      if (req.path === '/api/pyq' || req.path === '/api/saved' || req.path.startsWith('/api/chat/')) return res.json([]);
      if (req.path === '/api/search') return res.json({ query: '', total: 0, discussions: [], pyqs: [], teachers: [], confessions: [], exams: [] });
      return res.json(req.path.endsWith('s') || req.path.endsWith('s/') ? [] : {});
    }
    return res.status(503).json({ error: 'Service temporarily unavailable (database offline)' });
  }
  next(err);
});

// Global error handler — Multer/file errors become clean 400s, never stack traces
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && (err.name === 'MulterError' || /Only (PDF|JPG|PNG|image)/.test(err.message || ''))) {
    return res.status(400).json({ error: err.message || 'File upload failed.' });
  }
  if (err && err.name === 'CastError') {
    return res.status(400).json({ error: 'Invalid ID in request URL.' });
  }
  if (err && err.name === 'ValidationError') {
    return res.status(400).json({ error: 'Invalid data sent to server.' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request is too large.' });
  }
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ error: 'Invalid JSON body.' });
  }
  console.error(err);
  res.status(500).json({ error: 'Something went wrong.' });
});

// Socket auth via JWT
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (token) socket.data.user = jwt.verify(token, process.env.JWT_SECRET, { algorithms: ['HS256'] });
    next();
  } catch { next(); }
});

io.on('connection', async (socket) => {
  // Behind Render's proxy every socket's peer address is the proxy, which
  // would make the per-IP connection limit global. Use the first forwarded
  // hop when Express is configured to trust the proxy.
  const forwarded = socket.handshake.headers['x-forwarded-for'];
  const ip = (app.get('trust proxy') && typeof forwarded === 'string' && forwarded.split(',')[0].trim())
    || socket.handshake.address || 'unknown';
  if (!connBucket.take(ip)) {
    socket.emit('chat message blocked', { reason: 'Too many connections — please wait a moment and refresh.' });
    socket.disconnect(true);
    return;
  }
  // Personal room ONLY from the verified JWT — never from client claims.
  // (Trusting a client-sent username here would let anyone eavesdrop on
  // someone else's DMs and notifications.)
  const username = socket.data.user?.username;
  if (username) {
    socket.join(`user:${username}`);
    socket.data.username = username;
    if (!onlineUsers.has(username)) onlineUsers.set(username, new Set());
    onlineUsers.get(username).add(socket.id);
    broadcastPresence();
  } else {
    socket.emit('chat presence', { users: Array.from(onlineUsers.keys()).sort(), count: onlineUsers.size });
  }

  socket.on('disconnect', () => {
    if (username && onlineUsers.has(username)) {
      const set = onlineUsers.get(username);
      set.delete(socket.id);
      if (set.size === 0) onlineUsers.delete(username);
      broadcastPresence();
    }
  });

  const sendChatHistory = () => {
    if (mongoose.connection.readyState !== 1) {
      socket.emit('chat history', []);
      return;
    }
    const since = new Date(Date.now() - THIRTY_DAYS_SEC * 1000);
    ChatMessage.find({ createdAt: { $gte: since } }).select('-reports').sort({ createdAt: -1 }).limit(150).lean()
      .then((history) => socket.emit('chat history', history.reverse()))
      .catch((e) => console.error('chat history error:', e.message));
  };

  // Clients that navigate to /chat after initial login connect request history on mount
  socket.on('request chat history', sendChatHistory);

  // NOTE: handlers are registered BEFORE the history fetch below. History
  // needs a DB round-trip (slow on cold Atlas); anything sent in that window
  // would otherwise vanish silently.
  socket.on('chat message', async (raw) => {
    try {
      const data = raw && typeof raw === 'object' ? raw : {};
      const name = socket.data.username;
      const userId = socket.data.user?.id;
      if (!name || !userId) { socket.emit('chat message blocked', { reason: 'Login to chat.' }); return; }
      const cleanMsg = String(data.message || '').slice(0, 1000).trim();
      if (!cleanMsg) return;
      if (!msgBucket.take(`chat:${name}`)) { socket.emit('chat message blocked', { reason: 'Slow down — you are sending messages too fast.' }); return; }
      const now = Date.now();
      const prev = lastChat.get(name);
      if (prev && prev.text === cleanMsg && now - prev.at < 30000) {
        socket.emit('chat message blocked', { reason: 'You already sent that — no need to repeat it.' });
        return;
      }
      lastChat.set(name, { text: cleanMsg, at: now });
      if (lastChat.size > 2000) lastChat.clear();
      if (mongoose.connection.readyState === 1) {
        const status = await getUserStatus(userId);
        if (!status.exists || status.isBanned) {
          socket.emit('chat message blocked', { reason: 'Your account has been suspended.' });
          socket.disconnect(true);
          return;
        }
      }
      if (containsAbuse(cleanMsg)) { socket.emit('chat message blocked', { reason: 'Please keep it respectful.' }); return; }

      let replyTo;
      if (data.replyTo && typeof data.replyTo === 'object') {
        const rUser = String(data.replyTo.username || '').slice(0, 24).trim();
        const rSnippet = String(data.replyTo.snippet || '').slice(0, 140).trim();
        const rId = String(data.replyTo.messageId || '').slice(0, 40).trim();
        if (rUser && rSnippet) replyTo = { messageId: rId, username: rUser, snippet: rSnippet };
      }

      const candidateMentions = extractMentions(cleanMsg, name);
      const docPayload = {
        username: name,
        kind: 'text',
        message: cleanMsg,
        mentions: candidateMentions,
        ...(replyTo ? { replyTo } : {}),
        reactions: [],
        createdAt: new Date()
      };

      if (mongoose.connection.readyState === 1) {
        const saved = await ChatMessage.create(docPayload);
        const verified = await resolveAndNotifyMentions(candidateMentions, name, saved._id, cleanMsg);
        if (verified.length !== candidateMentions.length) {
          saved.mentions = verified;
          await saved.save().catch(() => {});
        }
        io.emit('chat message', saved.toObject());
      } else {
        io.emit('chat message', { ...docPayload, _id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}` });
      }
    } catch (e) {
      console.error('chat error', e);
      socket.emit('chat message blocked', { reason: 'Message could not be sent. Try again.' });
    }
  });

  socket.on('chat poll', async (raw) => {
    try {
      const data = raw && typeof raw === 'object' ? raw : {};
      const name = socket.data.username;
      const userId = socket.data.user?.id;
      if (!name || !userId) { socket.emit('chat message blocked', { reason: 'Login to create a poll.' }); return; }
      if (!msgBucket.take(`chat:${name}`)) { socket.emit('chat message blocked', { reason: 'Slow down — wait a few seconds before creating another poll.' }); return; }

      const question = String(data.question || '').slice(0, 180).trim();
      const rawOptions = Array.isArray(data.options) ? data.options : [];
      const seen = new Set();
      const cleanOptions = [];
      for (const opt of rawOptions) {
        const t = String(opt || '').slice(0, 80).trim();
        if (t && !seen.has(t.toLowerCase()) && cleanOptions.length < 5) {
          seen.add(t.toLowerCase());
          cleanOptions.push({ text: t, votes: [] });
        }
      }
      if (question.length < 3 || cleanOptions.length < 2) {
        socket.emit('chat message blocked', { reason: 'Polls need a question (3+ chars) and at least 2 unique options.' });
        return;
      }
      if (containsAbuse(question) || cleanOptions.some((o) => containsAbuse(o.text))) {
        socket.emit('chat message blocked', { reason: 'Please keep poll text respectful.' });
        return;
      }
      if (mongoose.connection.readyState === 1) {
        const status = await getUserStatus(userId);
        if (!status.exists || status.isBanned) {
          socket.emit('chat message blocked', { reason: 'Your account has been suspended.' });
          socket.disconnect(true);
          return;
        }
      }

      const candidateMentions = extractMentions(question, name);
      const docPayload = {
        username: name,
        kind: 'poll',
        message: question,
        mentions: candidateMentions,
        reactions: [],
        poll: {
          question,
          allowMultiple: Boolean(data.allowMultiple),
          options: cleanOptions
        },
        createdAt: new Date()
      };

      if (mongoose.connection.readyState === 1) {
        const saved = await ChatMessage.create(docPayload);
        await resolveAndNotifyMentions(candidateMentions, name, saved._id, `Poll: ${question}`);
        io.emit('chat message', saved.toObject());
      } else {
        io.emit('chat message', { ...docPayload, _id: `local-poll-${Date.now()}` });
      }
    } catch (e) {
      console.error('chat poll error', e);
      socket.emit('chat message blocked', { reason: 'Poll could not be created. Try again.' });
    }
  });

  socket.on('chat reaction', async (raw) => {
    try {
      const data = raw && typeof raw === 'object' ? raw : {};
      const name = socket.data.username;
      const userId = socket.data.user?.id;
      if (!name || !userId) { socket.emit('chat message blocked', { reason: 'Login to react.' }); return; }
      const messageId = String(data.messageId || '');
      const emoji = String(data.emoji || '');
      if (!ALLOWED_REACTIONS.has(emoji) || !mongoose.isValidObjectId(messageId)) return;
      if (!interactBucket.take(`react:${name}`)) return;
      if (mongoose.connection.readyState !== 1) return;

      const status = await getUserStatus(userId);
      if (!status.exists || status.isBanned) return;

      const msg = await ChatMessage.findById(messageId);
      if (!msg) return;
      const list = Array.isArray(msg.reactions) ? msg.reactions : [];
      const existing = list.find((r) => r.emoji === emoji);
      if (existing) {
        const idx = existing.users.indexOf(name);
        if (idx >= 0) existing.users.splice(idx, 1);
        else existing.users.push(name);
        msg.reactions = list.filter((r) => r.users.length > 0);
      } else {
        msg.reactions.push({ emoji, users: [name] });
      }
      await msg.save();
      io.emit('chat message updated', { _id: String(msg._id), reactions: msg.reactions });
    } catch (e) {
      console.error('chat reaction error', e);
    }
  });

  socket.on('chat poll vote', async (raw) => {
    try {
      const data = raw && typeof raw === 'object' ? raw : {};
      const name = socket.data.username;
      const userId = socket.data.user?.id;
      if (!name || !userId) { socket.emit('chat message blocked', { reason: 'Login to vote in polls.' }); return; }
      const messageId = String(data.messageId || '');
      const optionIndex = Number(data.optionIndex);
      if (!mongoose.isValidObjectId(messageId) || !Number.isInteger(optionIndex) || optionIndex < 0) return;
      if (!interactBucket.take(`vote:${name}`)) return;
      if (mongoose.connection.readyState !== 1) return;

      const status = await getUserStatus(userId);
      if (!status.exists || status.isBanned) return;

      const msg = await ChatMessage.findById(messageId);
      if (!msg || msg.kind !== 'poll' || !msg.poll || optionIndex >= msg.poll.options.length) return;

      const targetOpt = msg.poll.options[optionIndex];
      const alreadyVoted = targetOpt.votes.includes(name);

      if (msg.poll.allowMultiple) {
        if (alreadyVoted) targetOpt.votes = targetOpt.votes.filter((u) => u !== name);
        else targetOpt.votes.push(name);
      } else {
        for (const opt of msg.poll.options) {
          opt.votes = opt.votes.filter((u) => u !== name);
        }
        if (!alreadyVoted) targetOpt.votes.push(name);
      }

      msg.markModified('poll');
      await msg.save();
      io.emit('chat message updated', { _id: String(msg._id), poll: msg.poll });
    } catch (e) {
      console.error('chat poll vote error', e);
    }
  });

  socket.on('chat typing', (raw) => {
    const name = socket.data.username;
    if (!name) return;
    const typing = Boolean(raw && typeof raw === 'object' ? raw.typing : raw);
    socket.broadcast.emit('chat typing', { username: name, typing });
  });

  socket.on('dm message', async (raw) => {
    const { conversationId, text, attachment } = raw && typeof raw === 'object' ? raw : {};
    const from = socket.data.username;
    const userId = socket.data.user?.id;
    if (!from || !userId || !conversationId || !mongoose.isValidObjectId(conversationId)) return;
    if (mongoose.connection.readyState !== 1) {
      socket.emit('chat message blocked', { reason: 'Service temporarily unavailable (database offline).' });
      return;
    }
    const cleanDm = String(text || '').slice(0, 2000).trim();
    try {
      const [status, convo] = await Promise.all([
        getUserStatus(userId),
        Conversation.findById(conversationId).select('participants').lean()
      ]);
      if (!status.exists || status.isBanned) {
        socket.emit('chat message blocked', { reason: 'Your account has been suspended.' });
        socket.disconnect(true);
        return;
      }
      if (!convo) return;
      if (!convo.participants.some((p) => p.toString() === userId)) return; // not your chat
      const otherId = convo.participants.find((p) => p.toString() !== userId);
      if (!otherId) return;
      const other = await User.findById(otherId).select('username').lean();
      if (!other) return;
      const toUsername = other.username;

      // Attachment allowed ONLY if it came from POST /dms/upload by this same
      // user moments ago (registry claim) — kills malicious-URL injection.
      let file = null;
      if (attachment && attachment.publicId) {
        const dmsRouter = require('./routes/dms');
        file = dmsRouter.claimUpload ? dmsRouter.claimUpload(String(attachment.publicId), from) : null;
        if (!file) return; // forged or expired attachment — drop silently
      }
      if (!cleanDm && !file) return;
      if (!msgBucket.take(`dm:${from}`)) { socket.emit('chat message blocked', { reason: 'Slow down — you are sending messages too fast.' }); return; }
      if (containsAbuse(cleanDm)) { socket.emit('chat message blocked', { reason: 'Please keep it respectful.' }); return; }
      const dm = await DirectMessage.create({
        conversationId, sender: from, text: cleanDm,
        ...(file ? { fileUrl: file.fileUrl, fileName: file.fileName, publicId: file.publicId, resourceType: file.resourceType, rawPublicId: file.rawPublicId, rawUrl: file.rawUrl } : {})
      });
      const preview = cleanDm || `📎 ${file.fileName}`;
      const payload = { conversationId, _id: dm._id, sender: from, text: cleanDm, createdAt: dm.createdAt,
        ...(file ? { fileUrl: file.fileUrl, fileName: file.fileName } : {}) };
      io.to(`user:${toUsername}`).to(`user:${from}`).emit('dm message', payload);
      // Update conversation preview and notify recipient in parallel after emitting DM
      const sideEffects = [
        Conversation.findByIdAndUpdate(conversationId, { lastMessage: preview, lastMessageAt: new Date() })
      ];
      if (toUsername !== from) {
        sideEffects.push(
          Notification.create({ recipient: toUsername, type: 'dm', fromUser: from, refId: conversationId.toString(), text: `${from} sent you a message` })
            .then((n) => io.to(`user:${toUsername}`).emit('notification', n))
        );
      }
      await Promise.all(sideEffects);
    } catch (e) { console.error('DM error', e); }
  });

  // History loads last on purpose (see note above) — fire and forget.
  sendChatHistory();
});

// Crash diagnostics — log and exit non-zero (container/supervisor restarts us)
process.on('uncaughtException', (err) => { console.error('💥 uncaughtException:', err); process.exit(1); });
process.on('unhandledRejection', (reason) => { console.error('💥 unhandledRejection:', reason); process.exit(1); });

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => console.log(`🚀 CampusConnect API on http://0.0.0.0:${PORT} (${process.env.NODE_ENV || 'development'})`));

// Graceful shutdown — lets Render/Docker stop the container without dropping writes
function shutdown(signal) {
  console.log(`\n${signal} received — shutting down…`);
  server.close(() => {
    mongoose.connection.close(false).then(() => {
      console.log('MongoDB disconnected. Bye!');
      process.exit(0);
    });
  });
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
