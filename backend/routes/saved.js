const express = require('express');
const mongoose = require('mongoose');
const { SavedItem, SAVED_TYPES } = require('../models/SavedItem');
const { authMiddleware } = require('../middleware/auth');
const { actionRate } = require('../middleware/actionLimits');
const { toStr } = require('../utils/sanitize');

const router = express.Router();

// Validate internal navigation paths so saved snapshots can never store unsafe URL schemes
function safeLink(raw) {
  const s = toStr(raw, 200).trim();
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  return '/';
}

router.get('/', authMiddleware, async (req, res) => {
  const rawType = toStr(req.query.type, 20).trim();
  const filter = { userId: req.user.id };
  if (rawType && SAVED_TYPES.includes(rawType)) filter.itemType = rawType;
  const items = await SavedItem.find(filter).sort({ createdAt: -1 }).limit(200).lean();
  res.json(items);
});

router.post('/toggle', authMiddleware, actionRate('like'), async (req, res) => {
  const itemType = toStr(req.body.itemType, 20).trim();
  const refId = toStr(req.body.refId, 64).trim();
  if (!SAVED_TYPES.includes(itemType)) {
    return res.status(400).json({ error: 'Invalid item type.' });
  }
  if (!refId || !mongoose.isValidObjectId(refId)) {
    return res.status(400).json({ error: 'Invalid item ID.' });
  }

  const existing = await SavedItem.findOne({ userId: req.user.id, itemType, refId });
  if (existing) {
    await existing.deleteOne();
    return res.json({ saved: false, itemType, refId });
  }

  const snap = req.body.snapshot && typeof req.body.snapshot === 'object' ? req.body.snapshot : {};
  const created = await SavedItem.create({
    userId: req.user.id,
    itemType,
    refId,
    snapshot: {
      title: toStr(snap.title, 200).trim() || 'Saved item',
      subtitle: toStr(snap.subtitle, 240).trim(),
      meta: toStr(snap.meta, 160).trim(),
      link: safeLink(snap.link)
    }
  });
  res.status(201).json({ saved: true, item: created });
});

router.delete('/:itemType/:refId', authMiddleware, async (req, res) => {
  const itemType = toStr(req.params.itemType, 20).trim();
  const refId = toStr(req.params.refId, 64).trim();
  if (!SAVED_TYPES.includes(itemType) || !mongoose.isValidObjectId(refId)) {
    return res.status(400).json({ error: 'Invalid bookmark identifier.' });
  }
  await SavedItem.deleteOne({ userId: req.user.id, itemType, refId });
  res.json({ deleted: true });
});

module.exports = router;
