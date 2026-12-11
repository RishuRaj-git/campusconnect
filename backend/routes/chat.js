const express = require('express');
const mongoose = require('mongoose');
const { ChatMessage, THIRTY_DAYS_SEC } = require('../models/Chat');
const User = require('../models/User');
const { authMiddleware } = require('../middleware/auth');
const { actionRate } = require('../middleware/actionLimits');
const { toStr, escapeRegex } = require('../utils/sanitize');

const router = express.Router();

const ALLOWED_REPORT_REASONS = new Set([
  'Spam or scam',
  'Harassment or bullying',
  'Hate speech or abuse',
  'Inappropriate content'
]);

// Fetch up to 200 chat messages from the past 30 days (public read so visitors
// can browse campus discussions even before logging in). Never expose private reports.
router.get('/messages', async (req, res) => {
  const since = new Date(Date.now() - THIRTY_DAYS_SEC * 1000);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 150));
  const q = toStr(req.query.q, 80).trim();

  const filter = { createdAt: { $gte: since } };
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i');
    filter.$or = [
      { message: rx },
      { username: rx },
      { 'poll.question': rx },
      { 'poll.options.text': rx }
    ];
  }

  const rows = await ChatMessage.find(filter)
    .select('-reports')
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json(rows.reverse());
});

// Report an inappropriate chat message for campus moderation review.
router.post('/messages/:id/report', authMiddleware, actionRate({ max: 10, windowMs: 10 * 60 * 1000 }), async (req, res) => {
  const id = String(req.params.id || '');
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ error: 'Invalid message id.' });
  }
  const rawReason = toStr(req.body?.reason, 80).trim();
  const reason = ALLOWED_REPORT_REASONS.has(rawReason) ? rawReason : 'Inappropriate content';

  const msg = await ChatMessage.findById(id);
  if (!msg) return res.status(404).json({ error: 'Message not found.' });
  if (msg.username === req.user.username) {
    return res.status(400).json({ error: 'You cannot report your own message.' });
  }

  const already = (msg.reports || []).some((r) => r.reporter === req.user.username);
  if (already) {
    return res.json({ reported: true, message: 'You already reported this message.' });
  }

  msg.reports.push({ reporter: req.user.username, reason });
  await msg.save();

  res.json({ reported: true, message: 'Message reported to campus moderators.' });
});

// Safe username lookup for @mention autocomplete — exposes only public identity fields.
router.get('/users', async (req, res) => {
  const q = toStr(req.query.q, 24).trim().replace(/^@+/, '');
  const filter = { isBanned: { $ne: true } };
  if (q) {
    filter.username = new RegExp(`^${escapeRegex(q)}`, 'i');
  }

  const users = await User.find(filter)
    .sort({ updatedAt: -1 })
    .limit(8)
    .select('username branch semester avatarUrl')
    .lean();

  res.json(users);
});

module.exports = router;
