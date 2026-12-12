const express = require('express');
const mongoose = require('mongoose');
const Discussion = require('../models/Discussion');
const PYQ = require('../models/PYQ');
const { Teacher } = require('../models/Teacher');
const Exam = require('../models/Exam');
const { Confession } = require('../models/Confession');
const confessionsRouter = require('./confessions');
const { escapeRegExp, toStr } = require('../utils/sanitize');

const router = express.Router();

const ALLOWED_TYPES = new Set(['all', 'discussions', 'pyqs', 'teachers', 'confessions', 'exams']);

router.get('/', async (req, res) => {
  const q = toStr(req.query.q, 100).trim();
  const rawType = toStr(req.query.type, 20).trim().toLowerCase();
  const type = ALLOWED_TYPES.has(rawType) ? rawType : 'all';

  if (q.length < 2) {
    return res.json({
      query: q,
      total: 0,
      discussions: [],
      pyqs: [],
      teachers: [],
      confessions: [],
      exams: []
    });
  }

  const rx = new RegExp(escapeRegExp(q), 'i');

  if (mongoose.connection.readyState !== 1) {
    const memConfessions = (type === 'all' || type === 'confessions')
      ? confessionsRouter.searchMemoryConfessions(rx, 6)
      : [];
    return res.json({
      query: q,
      total: memConfessions.length,
      discussions: [],
      pyqs: [],
      teachers: [],
      confessions: memConfessions,
      exams: []
    });
  }

  const want = (k) => type === 'all' || type === k;
  const limit = type === 'all' ? 6 : 15;

  const [discussions, pyqs, teachers, confessions, exams] = await Promise.all([
    want('discussions')
      ? Discussion.find({ $or: [{ title: rx }, { content: rx }] })
          .sort({ createdAt: -1 })
          .limit(limit)
          .select('title content author likes comments createdAt')
          .lean()
      : [],
    want('pyqs')
      ? PYQ.find({ $or: [{ title: rx }, { subject: rx }, { branch: rx }, { notes: rx }] })
          .sort({ year: -1, createdAt: -1 })
          .limit(limit)
          .select('title branch subject year semester examType fileName downloads')
          .lean()
      : [],
    want('teachers')
      ? Teacher.find({ $or: [{ name: rx }, { department: rx }, { subjects: rx }, { bio: rx }] })
          .sort({ ratingCount: -1, name: 1 })
          .limit(limit)
          .select('name department subjects avgOverall ratingCount')
          .lean()
      : [],
    want('confessions')
      ? Confession.find({ hidden: { $ne: true }, $or: [{ title: rx }, { body: rx }, { category: rx }] })
          .sort({ createdAt: -1 })
          .limit(limit)
          .select('number category title body alias replies createdAt')
          .lean()
      : [],
    want('exams')
      ? Exam.find({ isPersonal: { $ne: true }, $or: [{ title: rx }, { subject: rx }, { branch: rx }, { venue: rx }] })
          .sort({ examDate: 1 })
          .limit(Math.min(limit, 8))
          .select('title subject branch examDate examType venue')
          .lean()
      : []
  ]);

  const cleanDiscussions = discussions.map((d) => ({
    _id: String(d._id),
    title: d.title,
    content: (d.content || '').slice(0, 140),
    author: d.author,
    likesCount: (d.likes || []).length,
    answersCount: (d.comments || []).length,
    createdAt: d.createdAt
  }));

  const cleanConfessions = confessions.map((c) => ({
    _id: String(c._id),
    number: c.number || 1,
    category: c.category || 'Confession',
    title: c.title || '',
    body: (c.body || '').slice(0, 140),
    alias: c.alias,
    replyCount: (c.replies || []).length,
    createdAt: c.createdAt
  }));

  const total =
    cleanDiscussions.length +
    pyqs.length +
    teachers.length +
    cleanConfessions.length +
    exams.length;

  res.json({
    query: q,
    total,
    discussions: cleanDiscussions,
    pyqs,
    teachers,
    confessions: cleanConfessions,
    exams
  });
});

module.exports = router;
