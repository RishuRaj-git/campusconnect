const express = require('express');
const { ChatMessage, THIRTY_DAYS_SEC } = require('../models/Chat');
const User = require('../models/User');
const { toStr, escapeRegex } = require('../utils/sanitize');

const router = express.Router();

// Fetch up to 200 chat messages from the past 30 days (public read so visitors
// can browse campus discussions even before logging in).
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
    .sort({ createdAt: -1 })
    .limit(limit)
    .lean();

  res.json(rows.reverse());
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
