const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { userStatusCache } = require('../utils/cache');

function requiredEnv(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required env var ${name}. Copy .env.example to .env.`);
  return v;
}

// Decode + validate the bearer token. Returns null for missing/invalid tokens
// (never throws), so callers can decide whether auth is required or optional.
function verifiedPayload(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET, { algorithms: ['HS256'] });
    if (!payload || typeof payload.id !== 'string' || typeof payload.username !== 'string') return null;
    return payload;
  } catch {
    return null;
  }
}

// Fetch user ban/admin status with short TTL cache (invalidated immediately on
// ban/unban) so authenticated requests, admin checks, and socket messages don't
// pay a full MongoDB round-trip on every single call.
async function getUserStatus(userId) {
  const key = String(userId);
  const cached = userStatusCache.get(key);
  if (cached !== undefined) return cached;
  const u = await User.findById(key).select('isBanned isAdmin').lean();
  const status = u ? { exists: true, isBanned: !!u.isBanned, isAdmin: !!u.isAdmin } : { exists: false, isBanned: false, isAdmin: false };
  userStatusCache.set(key, status);
  return status;
}

function invalidateUserStatus(userId) {
  if (userId) userStatusCache.delete(String(userId));
}

function authMiddleware(req, res, next) {
  if (!(req.headers.authorization || '').startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Login required.' });
  }
  const payload = verifiedPayload(req);
  if (!payload) return res.status(401).json({ error: 'Session expired. Please log in again.' });
  // Enforce bans on every authenticated request (cache is invalidated immediately on ban/unban).
  getUserStatus(payload.id)
    .then((status) => {
      if (!status.exists) return res.status(401).json({ error: 'Account no longer exists.' });
      if (status.isBanned) return res.status(403).json({ error: 'Your account has been suspended.' });
      req.user = { ...payload, isAdmin: status.isAdmin };
      next();
    })
    .catch((err) => next(err));
}

// For routes that are public but personalise their response (e.g. a profile
// only exposing its enrollment number to its owner). Invalid/expired tokens
// are treated as anonymous instead of blocking the public content.
function optionalAuth(req, res, next) {
  const payload = verifiedPayload(req);
  if (!payload) return next();
  getUserStatus(payload.id)
    .then((status) => {
      if (status.exists && !status.isBanned) {
        req.user = { ...payload, isAdmin: status.isAdmin };
      }
      next();
    })
    .catch(() => next());
}

module.exports = { authMiddleware, optionalAuth, requiredEnv, getUserStatus, invalidateUserStatus };
