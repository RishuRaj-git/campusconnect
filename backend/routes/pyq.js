const express = require('express');
const multer = require('multer');
const mongoose = require('mongoose');
const path = require('path');
const fs = require('fs');
const PYQ = require('../models/PYQ');
const { authMiddleware, optionalAuth } = require('../middleware/auth');
const { escapeRegExp, toStr } = require('../utils/sanitize');
const { actionRate } = require('../middleware/actionLimits');
const { containsAbuse } = require('../utils/profanity');
const { metaCache } = require('../utils/cache');
const crypto = require('crypto');

const router = express.Router();
const UPLOADS_ROOT = path.resolve(__dirname, '..', 'uploads');
const VIEW_TOKEN_TTL_MS = 15 * 60 * 1000;

function resolveUploadPath(fileUrl) {
  const rel = String(fileUrl || '').replace(/^\/uploads\/?/, '');
  const resolved = path.resolve(UPLOADS_ROOT, rel);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) return null;
  return resolved;
}

function isAllowedStorageUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === 'https:' && u.hostname === 'res.cloudinary.com';
  } catch {
    return false;
  }
}

// Short-lived view tokens: the in-app PDF iframe can't send an Authorization
// header, so it gets a single-purpose token instead of the JWT.
const viewTokens = new Map(); // token -> { pyqId, exp }
function mintViewToken(pyqId) {
  const t = crypto.randomBytes(16).toString('hex');
  viewTokens.set(t, { pyqId, exp: Date.now() + VIEW_TOKEN_TTL_MS });
  if (viewTokens.size > 2000) {
    for (const [k, v] of viewTokens) if (v.exp < Date.now()) viewTokens.delete(k);
  }
  return t;
}

const MIME = { '.pdf': 'application/pdf', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif' };
function mimeFor(name = '') {
  const m = name.match(/\.[a-zA-Z0-9]{2,5}$/);
  return MIME[(m || [''])[0].toLowerCase()] || 'application/octet-stream';
}

const MAX_FILE_MB = Math.min(50, Math.max(1, Number(process.env.MAX_FILE_MB) || 15));
const PYQ_EXT = new Set(['.pdf', '.jpg', '.jpeg', '.png']);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_MB * 1024 * 1024 },
  fileFilter: (req, file, cb) => PYQ_EXT.has(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new Error('Only PDF/JPG/PNG')) });
const { cloudinary, enabled: storageEnabled, uploadBuffer, destroyFile } = require('../utils/storage');

async function fetchUpstreamFile(pyq) {
  // Prefer rawUrl for PDFs: Cloudinary free accounts return 401 on `.pdf`-suffixed
  // image delivery URLs, whereas extensionless raw URLs deliver the PDF bytes with 200.
  const candidates = [];
  if (pyq.rawUrl && isAllowedStorageUrl(pyq.rawUrl)) candidates.push(pyq.rawUrl);
  if (pyq.fileUrl && pyq.fileUrl !== pyq.rawUrl && isAllowedStorageUrl(pyq.fileUrl)) {
    candidates.push(pyq.fileUrl);
  }

  let lastErr = new Error('No valid storage URL');
  for (const url of candidates) {
    try {
      const upstream = await fetch(url, { signal: AbortSignal.timeout(20000) });
      if (upstream.ok && upstream.body) return upstream;
      lastErr = new Error('upstream ' + upstream.status);
    } catch (err) {
      lastErr = err;
    }
  }

  // Fallback for legacy Cloudinary PDFs whose unsigned delivery URL returns 401:
  // ask Cloudinary's signed private_download_url API using our server credentials.
  if (storageEnabled() && (pyq.rawPublicId || pyq.publicId)) {
    const ext = path.extname(pyq.fileName || '').replace(/^\./, '').toLowerCase();
    const fallbacks = [];
    if (pyq.rawPublicId) {
      fallbacks.push(cloudinary.utils.private_download_url(pyq.rawPublicId, '', {
        resource_type: 'raw',
        expires_at: Math.floor(Date.now() / 1000) + 120
      }));
    }
    if (pyq.publicId) {
      fallbacks.push(cloudinary.utils.private_download_url(pyq.publicId, ext || 'pdf', {
        resource_type: pyq.resourceType || 'image',
        expires_at: Math.floor(Date.now() / 1000) + 120
      }));
    }
    for (const signedUrl of fallbacks) {
      try {
        const parsed = new URL(signedUrl);
        if (parsed.protocol !== 'https:' || (parsed.hostname !== 'api.cloudinary.com' && parsed.hostname !== 'res.cloudinary.com')) {
          continue;
        }
        const upstream = await fetch(signedUrl, { signal: AbortSignal.timeout(20000) });
        if (upstream.ok && upstream.body) return upstream;
        lastErr = new Error('signed upstream ' + upstream.status);
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr;
}

router.post('/:id/view-token', authMiddleware, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid paper ID.' });
  const pyq = await PYQ.findById(req.params.id).select('_id fileUrl rawUrl').lean();
  if (!pyq || (!pyq.fileUrl && !pyq.rawUrl)) return res.status(404).json({ error: 'File not found.' });
  res.json({ token: mintViewToken(pyq._id.toString()) });
});

// Streams the file with a correct inline/attachment Content-Type so the browser
// renders PDFs natively (no client PDF engine, no CORS/CSP battles — same origin).
router.get('/:id/view', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid paper ID.' });
  const v = viewTokens.get(String(req.query.t || ''));
  if (!v || v.exp < Date.now() || v.pyqId !== req.params.id) {
    return res.status(401).json({ error: 'View link expired. Reopen it.' });
  }
  const pyq = await PYQ.findById(req.params.id).select('fileUrl rawUrl fileName publicId rawPublicId resourceType').lean();
  if (!pyq || (!pyq.fileUrl && !pyq.rawUrl)) return res.status(404).json({ error: 'File not found.' });
  const safeName = (pyq.fileName || 'paper').replace(/["\r\n\\]/g, '_');
  const isDownload = req.query.download === '1';

  // Ensure the browser's built-in PDF viewer inside an iframe isn't blocked by
  // Helmet's default `object-src 'none'` on this streamed document response.
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'self' blob:; frame-ancestors *");

  if (pyq.fileUrl && pyq.fileUrl.startsWith('/uploads')) {
    const localPath = resolveUploadPath(pyq.fileUrl);
    if (!localPath) return res.status(400).json({ error: 'Invalid file path.' });
    res.setHeader('Content-Type', mimeFor(pyq.fileName));
    res.setHeader('Content-Disposition', isDownload ? `attachment; filename="${safeName}"` : `inline; filename="${safeName}"`);
    return res.sendFile(localPath);
  }
  if (!isAllowedStorageUrl(pyq.rawUrl) && !isAllowedStorageUrl(pyq.fileUrl)) {
    return res.status(400).json({ error: 'Unsupported file source.' });
  }
  try {
    const upstream = await fetchUpstreamFile(pyq);
    res.setHeader('Content-Type', mimeFor(pyq.fileName));
    res.setHeader('Content-Disposition', isDownload ? `attachment; filename="${safeName}"` : `inline; filename="${safeName}"`);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    const { Readable } = require('stream');
    const stream = Readable.fromWeb(upstream.body);
    // Without an error listener a mid-stream upstream failure becomes an
    // uncaught 'error' event (which would kill the whole process).
    stream.on('error', (err) => { console.error('view stream error:', err.message); res.destroy(err); });
    stream.pipe(res);
  } catch (e) {
    console.error('view stream failed:', e.message);
    if (!res.headersSent) res.status(502).json({ error: 'Could not load preview.' });
  }
});

router.get('/', optionalAuth, async (req, res) => {
  // Sanitise every filter: Express's query parser turns `?branch[$ne]=x`
  // into an object, which would otherwise reach Mongo as a query operator.
  const branch = toStr(req.query.branch, 80).trim();
  const subject = toStr(req.query.subject, 120).trim();
  const teacher = toStr(req.query.teacher, 60).trim();
  const yearStr = toStr(req.query.year, 10).trim();
  const q = toStr(req.query.q, 100).trim();
  const mine = req.query.mine === '1' || req.query.mine === 'true';

  if (mine && !req.user) {
    res.set('X-Total-Count', '0');
    return res.json([]);
  }

  const f = {};
  if (branch) f.branch = branch;
  if (subject) f.subject = subject;
  if (yearStr) {
    const yearNum = Number(yearStr);
    if (Number.isInteger(yearNum) && yearNum >= 1900 && yearNum <= 2100) f.year = yearNum;
  }
  if (mongoose.isValidObjectId(teacher)) f.teacher = teacher;
  if (mine && req.user) f.uploadedBy = req.user.id;
  if (q) {
    const rx = new RegExp(escapeRegExp(q), 'i');
    f.$or = [{ title: rx }, { subject: rx }, { branch: rx }, { notes: rx }];
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const [total, items] = await Promise.all([
    PYQ.countDocuments(f),
    // Never expose storage URLs/public ids in the public listing — that would
    // let anyone bypass the login-gated /download and /view endpoints.
    PYQ.find(f).sort({ createdAt: -1, year: -1 }).skip((page - 1) * limit).limit(limit)
      .select('-fileUrl -publicId -rawPublicId -rawUrl -resourceType')
      .populate('uploadedBy', 'username').populate('teacher', 'name').lean()
  ]);
  res.set('X-Total-Count', String(total));
  res.json(items);
});

router.get('/meta', async (req, res) => {
  const cached = metaCache.get('pyq:meta');
  if (cached) return res.json(cached);
  const [branches, subjects, years] = await Promise.all([PYQ.distinct('branch'), PYQ.distinct('subject'), PYQ.distinct('year')]);
  const meta = { branches: branches.sort(), subjects: subjects.sort(), years: years.sort((a, b) => b - a) };
  metaCache.set('pyq:meta', meta);
  res.json(meta);
});

router.post('/upload', authMiddleware, actionRate('upload'), upload.single('file'), async (req, res) => {
  const branch = toStr(req.body.branch, 80).trim();
  const subject = toStr(req.body.subject, 120).trim();
  const title = toStr(req.body.title, 200).trim();
  const notes = toStr(req.body.notes, 3000).trim();
  const teacherName = toStr(req.body.teacherName, 100).trim();
  const year = Number(req.body.year);
  const semesterNum = req.body.semester === '' || req.body.semester === undefined ? null : Number(req.body.semester);
  const examTypes = ['Mid-Term', 'End-Term', 'Internal', 'Practical', 'Other'];
  const examType = examTypes.includes(req.body.examType) ? req.body.examType : 'Other';
  if (!branch || !subject || !title) return res.status(400).json({ error: 'Branch, subject, title required.' });
  if (!Number.isInteger(year) || year < 1900 || year > 2100) return res.status(400).json({ error: 'Year must be a valid 4-digit year.' });
  if (semesterNum !== null && (!Number.isInteger(semesterNum) || semesterNum < 1 || semesterNum > 8)) {
    return res.status(400).json({ error: 'Semester must be 1–8.' });
  }
  if (!req.file && !notes) return res.status(400).json({ error: 'Upload a file or add notes.' });
  if (containsAbuse(title) || containsAbuse(notes)) {
    return res.status(400).json({ error: 'Please keep it respectful — title/notes blocked.' });
  }
  let teacher;
  if (teacherName) {
    const { Teacher } = require('../models/Teacher');
    const match = await Teacher.findOne({ name: new RegExp(`^${escapeRegExp(teacherName)}$`, 'i') }).select('_id');
    if (match) teacher = match._id; // links only to existing teachers — add new ones from the Teachers page
  }
  let fileUrl, fileName, publicId, resourceType, rawPublicId, rawUrl, pageCount = 1;
  if (req.file) {
    if (!storageEnabled()) return res.status(500).json({ error: 'File storage is not configured.' });
    try {
      const isPdf = path.extname(req.file.originalname).toLowerCase() === '.pdf';
      if (isPdf) {
        // Upload PDFs as extensionless `raw` assets: Cloudinary serves the exact
        // bytes cleanly (200) without `.pdf` ACL 401 blocks, and our `/view`
        // endpoint streams them with `Content-Type: application/pdf`.
        const raw = await uploadBuffer(req.file.buffer, { filename: req.file.originalname, resourceType: 'raw' });
        fileUrl = raw.url;
        rawUrl = raw.url;
        publicId = raw.publicId;
        rawPublicId = raw.publicId;
        resourceType = 'raw';
        pageCount = 1;
      } else {
        const up = await uploadBuffer(req.file.buffer, { filename: req.file.originalname, resourceType: 'auto' });
        fileUrl = up.url; publicId = up.publicId; resourceType = up.resourceType;
      }
      fileName = req.file.originalname;
    } catch (e) {
      console.error('Cloudinary upload failed:', e.message);
      return res.status(500).json({ error: 'Upload to storage failed. Try again.' });
    }
  }
  let pyq;
  try {
    pyq = await new PYQ({ branch, subject, year, semester: semesterNum ?? undefined, examType, title, notes, teacher,
      fileUrl, fileName, publicId, resourceType, rawPublicId, rawUrl, pageCount, uploadedBy: req.user.id }).save();
  } catch (err) {
    // Clean up orphaned cloud uploads if DB save fails
    if (publicId) destroyFile(publicId, resourceType).catch(() => {});
    if (rawPublicId && rawPublicId !== publicId) destroyFile(rawPublicId, 'raw').catch(() => {});
    throw err;
  }
  metaCache.delete('pyq:meta');
  const created = await PYQ.findById(pyq._id)
    .select('-fileUrl -publicId -rawPublicId -rawUrl -resourceType')
    .populate('uploadedBy', 'username').populate('teacher', 'name').lean();
  res.status(201).json(created);
});

// GET /api/pyq/:id/download — LOGIN REQUIRED. Atomically counts the download,
// then hands the client an authenticated same-origin stream URL.
router.get('/:id/download', authMiddleware, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid paper ID.' });
  const pyq = await PYQ.findOneAndUpdate(
    { _id: req.params.id, $or: [{ fileUrl: { $exists: true, $ne: '' } }, { rawUrl: { $exists: true, $ne: '' } }] },
    { $inc: { downloads: 1 } },
    { new: true }
  ).select('_id fileUrl rawUrl fileName').lean();
  if (!pyq || (!pyq.fileUrl && !pyq.rawUrl)) return res.status(404).json({ error: 'File not found.' });
  const token = mintViewToken(pyq._id.toString());
  res.json({ url: `/api/pyq/${pyq._id}/view?t=${token}&download=1`, fileName: pyq.fileName });
});

router.delete('/:id', authMiddleware, async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid paper ID.' });
  const pyq = await PYQ.findById(req.params.id);
  if (!pyq) return res.status(404).json({ error: 'Not found.' });
  if (pyq.uploadedBy.toString() !== req.user.id && !req.user.isAdmin) return res.status(403).json({ error: 'Not authorized.' });
  if (pyq.publicId) {
    await Promise.all([
      destroyFile(pyq.publicId, pyq.resourceType),
      pyq.rawPublicId && pyq.rawPublicId !== pyq.publicId ? destroyFile(pyq.rawPublicId, 'raw') : Promise.resolve()
    ]);
  } else if (pyq.fileUrl && pyq.fileUrl.startsWith('/uploads')) {
    const localPath = resolveUploadPath(pyq.fileUrl);
    if (localPath) fs.unlink(localPath, () => {});
  }
  await pyq.deleteOne();
  metaCache.delete('pyq:meta');
  res.json({ message: 'Deleted.' });
});
module.exports = router;
