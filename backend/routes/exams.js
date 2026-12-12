const express = require('express');
const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const { authMiddleware, optionalAuth } = require('../middleware/auth');
const { containsAbuse } = require('../utils/profanity');
const { toStr } = require('../utils/sanitize');

const router = express.Router();
const MAX_PERSONAL_EXAMS = 2;
const ALLOWED_TYPES = ['Mid-Term', 'End-Term', 'Internal', 'Practical', 'Other'];

// GET /api/exams — returns official campus exams plus the logged-in user's own
// personal countdowns (upcoming first by default; ?all=1 includes past exams).
// Personal exams belonging to other users are never exposed.
router.get('/', optionalAuth, async (req, res) => {
  const includePast = req.query.all === '1' || req.query.all === 'true';
  const now = new Date();

  const officialFilter = {
    isPersonal: { $ne: true },
    ...(includePast ? {} : { examDate: { $gte: now } })
  };

  let filter = officialFilter;
  if (req.user) {
    // Always include all of the user's own personal exams when ?includeAllPersonal=1
    // (used by /exams so past personal countdowns remain visible & deletable to free slots),
    // otherwise include upcoming personal exams alongside official upcoming exams.
    const includeAllPersonal = includePast || req.query.includeAllPersonal === '1';
    const personalFilter = {
      isPersonal: true,
      authorId: req.user.id,
      ...(includeAllPersonal ? {} : { examDate: { $gte: now } })
    };
    filter = { $or: [officialFilter, personalFilter] };
  }

  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 25));

  const [total, items, personalCount] = await Promise.all([
    Exam.countDocuments(filter),
    Exam.find(filter).sort({ examDate: 1 }).skip((page - 1) * limit).limit(limit).lean(),
    req.user ? Exam.countDocuments({ isPersonal: true, authorId: req.user.id }) : Promise.resolve(0)
  ]);

  res.set('X-Total-Count', String(total));
  res.set('X-Personal-Count', String(personalCount));
  res.set('X-Personal-Max', String(MAX_PERSONAL_EXAMS));
  res.json(items);
});

// POST /api/exams — any authenticated user can add up to 2 personal countdowns;
// admins can also publish official campus-wide dates by sending scope: 'campus'.
router.post('/', authMiddleware, async (req, res) => {
  const title = toStr(req.body.title, 120).trim();
  const subject = toStr(req.body.subject, 80).trim();
  const branch = toStr(req.body.branch, 40).trim();
  const venue = toStr(req.body.venue, 120).trim();
  if (!title || !req.body.examDate) return res.status(400).json({ error: 'Title and date are required.' });
  if (containsAbuse(title) || containsAbuse(subject) || containsAbuse(venue)) {
    return res.status(400).json({ error: 'Please keep it respectful.' });
  }
  const date = new Date(String(req.body.examDate));
  if (isNaN(date.getTime())) return res.status(400).json({ error: 'Invalid date.' });

  const wantsCampus = req.body.scope === 'campus';
  if (wantsCampus && !req.user.isAdmin) {
    return res.status(403).json({ error: 'Only admins can add official campus exams.' });
  }
  const isPersonal = !wantsCampus;

  if (isPersonal) {
    const existingCount = await Exam.countDocuments({ isPersonal: true, authorId: req.user.id });
    if (existingCount >= MAX_PERSONAL_EXAMS) {
      return res.status(400).json({
        error: `You can add a maximum of ${MAX_PERSONAL_EXAMS} personal exam countdowns. Delete one first to add another.`
      });
    }
  }

  const exam = await new Exam({
    title,
    subject,
    branch,
    examDate: date,
    examType: ALLOWED_TYPES.includes(req.body.examType) ? req.body.examType : 'End-Term',
    venue,
    isPersonal,
    author: req.user.username,
    authorId: req.user.id
  }).save();

  res.status(201).json(exam);
});

// DELETE /api/exams/:id — users can delete their own personal countdowns;
// admins can delete any exam (including official campus exams).
router.delete('/:id', authMiddleware, async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    return res.status(404).json({ error: 'Not found.' });
  }
  const exam = await Exam.findById(req.params.id);
  if (!exam) return res.status(404).json({ error: 'Not found.' });

  if (exam.isPersonal) {
    const isOwner = exam.authorId && String(exam.authorId) === String(req.user.id);
    if (!isOwner && !req.user.isAdmin) {
      return res.status(403).json({ error: 'You can only delete your own personal exam countdown.' });
    }
  } else if (!req.user.isAdmin) {
    return res.status(403).json({ error: 'Only admins can delete official campus exams.' });
  }

  await exam.deleteOne();
  res.json({ message: 'Deleted.' });
});

module.exports = router;
