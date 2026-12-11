const crypto = require('crypto');
const express = require('express');
const mongoose = require('mongoose');
const { Confession, CONFESSION_CATEGORIES, REACTION_KEYS } = require('../models/Confession');
const { optionalAuth } = require('../middleware/auth');
const { containsAbuse } = require('../utils/profanity');
const { escapeRegExp, toStr } = require('../utils/sanitize');
const { actionRate, duplicateText } = require('../middleware/actionLimits');

const router = express.Router();

const ANON_ADJECTIVES = [
  'Midnight', 'Quiet', 'Sleepy', 'Canteen', 'Hostel', 'Library',
  'Last-Bench', 'Backyard', 'Coffee', 'Neon', 'Rainy', 'Hidden'
];
const ANON_NOUNS = [
  'Owl', 'Ghost', 'Philosopher', 'Phantom', 'Wanderer', 'Dreamer',
  'Scholar', 'Nomad', 'Fox', 'Shadow', 'Thinker', 'Rebel'
];

function generateAlias() {
  const adj = ANON_ADJECTIVES[crypto.randomInt(ANON_ADJECTIVES.length)];
  const noun = ANON_NOUNS[crypto.randomInt(ANON_NOUNS.length)];
  const num = crypto.randomInt(10, 999);
  return `${adj} ${noun} #${num}`;
}

const EPHEMERAL_ANON_SECRET = crypto.randomBytes(32).toString('hex');

// Hash the client's anonymous session token using HMAC-SHA256 with the server
// secret so raw tokens are never persisted and no real identity is ever tied.
function getAnonHash(req) {
  const raw = toStr(req.headers['x-anon-token'], 128).trim();
  const seed = raw.length >= 12 ? raw : `ip:${req.ip || 'anon'}`;
  const secret = process.env.JWT_SECRET || EPHEMERAL_ANON_SECRET;
  return crypto.createHmac('sha256', secret).update(`anon:${seed}`).digest('hex');
}

// Convert a confession document into a strictly anonymous public payload.
// Never exposes authorHash, reports, or voter hashes.
function serializeConfession(doc, callerHash, isAdmin) {
  const upvotes = Array.isArray(doc.upvotes) ? doc.upvotes : [];
  const reactions = doc.reactions || {};
  const reactionCounts = {};
  const myReactions = [];
  for (const key of REACTION_KEYS) {
    const arr = Array.isArray(reactions[key]) ? reactions[key] : [];
    reactionCounts[key] = arr.length;
    if (callerHash && arr.includes(callerHash)) myReactions.push(key);
  }
  const replies = (doc.replies || []).map((r) => {
    const rUp = Array.isArray(r.upvotes) ? r.upvotes : [];
    return {
      _id: String(r._id),
      alias: r.alias,
      isOp: Boolean(r.isOp),
      body: r.body,
      upvoteCount: rUp.length,
      upvoted: Boolean(callerHash && rUp.includes(callerHash)),
      createdAt: r.createdAt
    };
  });
  return {
    _id: String(doc._id),
    number: doc.number || 1,
    category: doc.category || 'Confession',
    title: doc.title || '',
    body: doc.body,
    alias: doc.alias,
    upvoteCount: upvotes.length,
    upvoted: Boolean(callerHash && upvotes.includes(callerHash)),
    reactionCounts,
    myReactions,
    replyCount: replies.length,
    replies,
    canDelete: Boolean(isAdmin || (callerHash && doc.authorHash === callerHash)),
    createdAt: doc.createdAt
  };
}

// Preview-only fallback store used ONLY when MongoDB is disconnected in local sandbox.
// Production (MongoDB connected) never touches this array.
const memoryStore = [];
let memorySeq = 1;
const isDbUp = () => mongoose.connection.readyState === 1;

function searchMemoryConfessions(rx, limit = 6) {
  return memoryStore
    .filter((c) => !c.hidden && (rx.test(c.title) || rx.test(c.body) || rx.test(c.category)))
    .slice(0, limit)
    .map((c) => serializeConfession(c, '', false));
}

router.get('/', optionalAuth, async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  const category = toStr(req.query.category, 40).trim();
  const sort = toStr(req.query.sort, 20).trim();
  const q = toStr(req.query.search, 100).trim();
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  if (!isDbUp()) {
    let list = memoryStore.filter((c) => !c.hidden);
    if (category && CONFESSION_CATEGORIES.includes(category)) {
      list = list.filter((c) => c.category === category);
    }
    if (q) {
      const rx = new RegExp(escapeRegExp(q), 'i');
      list = list.filter((c) => rx.test(c.title) || rx.test(c.body) || rx.test(c.alias));
    }
    if (sort === 'top') {
      list = [...list].sort((a, b) => (b.upvotes.length - a.upvotes.length) || (new Date(b.createdAt) - new Date(a.createdAt)));
    } else if (sort === 'discussed') {
      list = [...list].sort((a, b) => (b.replies.length - a.replies.length) || (new Date(b.createdAt) - new Date(a.createdAt)));
    } else {
      list = [...list].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    res.set('X-Total-Count', String(list.length));
    return res.json(list.slice(skip, skip + limit).map((c) => serializeConfession(c, callerHash, isAdmin)));
  }

  const filter = { hidden: { $ne: true } };
  if (category && CONFESSION_CATEGORIES.includes(category)) filter.category = category;
  if (q) {
    const rx = new RegExp(escapeRegExp(q), 'i');
    filter.$or = [{ title: rx }, { body: rx }, { alias: rx }];
  }

  let docs;
  if (sort === 'top' || sort === 'discussed') {
    const sortField = sort === 'top' ? 'upvoteScore' : 'replyScore';
    docs = await Confession.aggregate([
      { $match: filter },
      {
        $addFields: {
          upvoteScore: { $size: { $ifNull: ['$upvotes', []] } },
          replyScore: { $size: { $ifNull: ['$replies', []] } }
        }
      },
      { $sort: { [sortField]: -1, createdAt: -1 } },
      { $skip: skip },
      { $limit: limit }
    ]);
  } else {
    docs = await Confession.find(filter)
      .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();
  }

  const total = await Confession.countDocuments(filter);
  res.set('X-Total-Count', String(total));
  res.json(docs.map((d) => serializeConfession(d, callerHash, isAdmin)));
});

router.post('/', optionalAuth, actionRate('write'), async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  const title = toStr(req.body.title, 120).trim();
  const body = toStr(req.body.body, 2000).trim();
  const rawCategory = toStr(req.body.category, 40).trim();
  const category = CONFESSION_CATEGORIES.includes(rawCategory) ? rawCategory : 'Confession';
  const rawAlias = toStr(req.body.alias, 36).trim();
  const alias = rawAlias || generateAlias();

  if (body.length < 3) return res.status(400).json({ error: 'Write at least a few words before posting.' });
  if (containsAbuse(title) || containsAbuse(body) || containsAbuse(alias)) {
    return res.status(400).json({ error: 'Please keep anonymous posts respectful — no slurs or harassment.' });
  }
  if (duplicateText(`confess:${callerHash}`, `${title}\n${body}`, 3 * 60 * 1000)) {
    return res.status(429).json({ error: 'You already posted that — no need to send it twice.' });
  }

  if (!isDbUp()) {
    const item = {
      _id: new mongoose.Types.ObjectId().toString(),
      number: memorySeq++,
      category,
      title,
      body,
      alias,
      authorHash: callerHash,
      upvotes: [],
      reactions: { heart: [], laugh: [], shock: [], fire: [], hug: [] },
      replies: [],
      reports: [],
      hidden: false,
      createdAt: new Date().toISOString()
    };
    memoryStore.unshift(item);
    if (memoryStore.length > 200) memoryStore.pop();
    return res.status(201).json(serializeConfession(item, callerHash, isAdmin));
  }

  const latest = await Confession.findOne().sort({ number: -1 }).select('number').lean();
  const nextNumber = (latest?.number || 0) + 1;
  const created = await Confession.create({
    number: nextNumber,
    category,
    title,
    body,
    alias,
    authorHash: callerHash
  });
  const fresh = await Confession.findById(created._id)
    .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes')
    .lean();
  res.status(201).json(serializeConfession(fresh, callerHash, isAdmin));
});

router.post('/:id/upvote', optionalAuth, actionRate('like'), async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid confession ID.' });

  if (!isDbUp()) {
    const item = memoryStore.find((c) => c._id === req.params.id && !c.hidden);
    if (!item) return res.status(404).json({ error: 'Not found.' });
    const idx = item.upvotes.indexOf(callerHash);
    if (idx === -1) item.upvotes.push(callerHash); else item.upvotes.splice(idx, 1);
    return res.json(serializeConfession(item, callerHash, isAdmin));
  }

  const doc = await Confession.findOne({ _id: req.params.id, hidden: { $ne: true } })
    .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  const idx = doc.upvotes.indexOf(callerHash);
  if (idx === -1) doc.upvotes.push(callerHash); else doc.upvotes.splice(idx, 1);
  await doc.save();
  res.json(serializeConfession(doc.toObject(), callerHash, isAdmin));
});

router.post('/:id/react', optionalAuth, actionRate('like'), async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  const reaction = toStr(req.body.reaction, 16).trim();
  if (!REACTION_KEYS.includes(reaction)) return res.status(400).json({ error: 'Invalid reaction.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid confession ID.' });

  if (!isDbUp()) {
    const item = memoryStore.find((c) => c._id === req.params.id && !c.hidden);
    if (!item) return res.status(404).json({ error: 'Not found.' });
    const arr = item.reactions[reaction];
    const idx = arr.indexOf(callerHash);
    if (idx === -1) arr.push(callerHash); else arr.splice(idx, 1);
    return res.json(serializeConfession(item, callerHash, isAdmin));
  }

  const doc = await Confession.findOne({ _id: req.params.id, hidden: { $ne: true } })
    .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  if (!doc.reactions) doc.reactions = {};
  if (!Array.isArray(doc.reactions[reaction])) doc.reactions[reaction] = [];
  const arr = doc.reactions[reaction];
  const idx = arr.indexOf(callerHash);
  if (idx === -1) arr.push(callerHash); else arr.splice(idx, 1);
  doc.markModified('reactions');
  await doc.save();
  res.json(serializeConfession(doc.toObject(), callerHash, isAdmin));
});

router.post('/:id/replies', optionalAuth, actionRate('write'), async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid confession ID.' });

  const body = toStr(req.body.body, 800).trim();
  const rawAlias = toStr(req.body.alias, 36).trim();
  if (!body) return res.status(400).json({ error: 'Reply cannot be empty.' });
  if (containsAbuse(body) || containsAbuse(rawAlias)) {
    return res.status(400).json({ error: 'Please keep replies respectful.' });
  }
  if (duplicateText(`confess-reply:${callerHash}:${req.params.id}`, body, 60 * 1000)) {
    return res.status(429).json({ error: 'You already sent that reply.' });
  }

  if (!isDbUp()) {
    const item = memoryStore.find((c) => c._id === req.params.id && !c.hidden);
    if (!item) return res.status(404).json({ error: 'Not found.' });
    if (item.replies.length >= 200) return res.status(400).json({ error: 'This thread is full.' });
    const isOp = item.authorHash === callerHash;
    item.replies.push({
      _id: new mongoose.Types.ObjectId().toString(),
      alias: isOp ? item.alias : (rawAlias || generateAlias()),
      isOp,
      body,
      authorHash: callerHash,
      upvotes: [],
      createdAt: new Date().toISOString()
    });
    return res.status(201).json(serializeConfession(item, callerHash, isAdmin));
  }

  const doc = await Confession.findOne({ _id: req.params.id, hidden: { $ne: true } })
    .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  if (doc.replies.length >= 200) return res.status(400).json({ error: 'This thread is full.' });
  const isOp = doc.authorHash === callerHash;
  doc.replies.push({
    alias: isOp ? doc.alias : (rawAlias || generateAlias()),
    isOp,
    body,
    authorHash: callerHash,
    upvotes: []
  });
  await doc.save();
  res.status(201).json(serializeConfession(doc.toObject(), callerHash, isAdmin));
});

router.post('/:id/replies/:replyId/upvote', optionalAuth, actionRate('like'), async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  if (!mongoose.isValidObjectId(req.params.id) || !mongoose.isValidObjectId(req.params.replyId)) {
    return res.status(400).json({ error: 'Invalid ID.' });
  }

  if (!isDbUp()) {
    const item = memoryStore.find((c) => c._id === req.params.id && !c.hidden);
    if (!item) return res.status(404).json({ error: 'Not found.' });
    const rep = item.replies.find((r) => r._id === req.params.replyId);
    if (!rep) return res.status(404).json({ error: 'Reply not found.' });
    const idx = rep.upvotes.indexOf(callerHash);
    if (idx === -1) rep.upvotes.push(callerHash); else rep.upvotes.splice(idx, 1);
    return res.json(serializeConfession(item, callerHash, isAdmin));
  }

  const doc = await Confession.findOne({ _id: req.params.id, hidden: { $ne: true } })
    .select('+authorHash +upvotes +reactions.heart +reactions.laugh +reactions.shock +reactions.fire +reactions.hug +replies.upvotes');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  const rep = doc.replies.id(req.params.replyId);
  if (!rep) return res.status(404).json({ error: 'Reply not found.' });
  if (!Array.isArray(rep.upvotes)) rep.upvotes = [];
  const idx = rep.upvotes.indexOf(callerHash);
  if (idx === -1) rep.upvotes.push(callerHash); else rep.upvotes.splice(idx, 1);
  await doc.save();
  res.json(serializeConfession(doc.toObject(), callerHash, isAdmin));
});

router.post('/:id/report', optionalAuth, actionRate('light'), async (req, res) => {
  const callerHash = getAnonHash(req);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID.' });

  if (!isDbUp()) {
    const item = memoryStore.find((c) => c._id === req.params.id);
    if (!item) return res.status(404).json({ error: 'Not found.' });
    if (!item.reports.includes(callerHash)) item.reports.push(callerHash);
    if (item.reports.length >= 5) item.hidden = true;
    return res.json({ reported: true, hidden: item.hidden });
  }

  const doc = await Confession.findById(req.params.id).select('+reports');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  if (!doc.reports.includes(callerHash)) doc.reports.push(callerHash);
  if (doc.reports.length >= 5) doc.hidden = true;
  await doc.save();
  res.json({ reported: true, hidden: doc.hidden });
});

router.delete('/:id', optionalAuth, async (req, res) => {
  const callerHash = getAnonHash(req);
  const isAdmin = Boolean(req.user?.isAdmin);
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ error: 'Invalid ID.' });

  if (!isDbUp()) {
    const idx = memoryStore.findIndex((c) => c._id === req.params.id);
    if (idx === -1) return res.status(404).json({ error: 'Not found.' });
    if (!isAdmin && memoryStore[idx].authorHash !== callerHash) {
      return res.status(403).json({ error: 'You can only delete your own anonymous posts.' });
    }
    memoryStore.splice(idx, 1);
    return res.json({ deleted: true });
  }

  const doc = await Confession.findById(req.params.id).select('+authorHash');
  if (!doc) return res.status(404).json({ error: 'Not found.' });
  if (!isAdmin && doc.authorHash !== callerHash) {
    return res.status(403).json({ error: 'You can only delete your own anonymous posts.' });
  }
  await doc.deleteOne();
  res.json({ deleted: true });
});

router.searchMemoryConfessions = searchMemoryConfessions;

module.exports = router;
