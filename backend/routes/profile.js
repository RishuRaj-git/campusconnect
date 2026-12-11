const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const User = require('../models/User');
const Discussion = require('../models/Discussion');
const PYQ = require('../models/PYQ');
const { ChatMessage } = require('../models/Chat');
const { authMiddleware, optionalAuth } = require('../middleware/auth');
const { actionRate } = require('../middleware/actionLimits');
const { containsAbuse } = require('../utils/profanity');
const { toStr } = require('../utils/sanitize');

const router = express.Router();
// Memory storage — avatars stream straight to Cloudinary, never touch disk.
const AVATAR_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, cb) => (AVATAR_EXT.has(path.extname(file.originalname).toLowerCase()) ? cb(null, true) : cb(new Error('Only JPG/PNG/WEBP')))
});
const { enabled: storageEnabled, uploadBuffer, destroyFile } = require('../utils/storage');

const UPLOADS_ROOT = path.resolve(__dirname, '..', 'uploads');

function computeBadges(user, stats) {
  const profileComplete = Boolean(user.branch && user.semester && user.bio);
  const totalActivity = stats.pyqCount + stats.discussionCount + stats.answerCount + stats.chatCount;

  return [
    {
      id: 'pyq-contributor',
      icon: '📚',
      name: 'PYQ Contributor',
      category: 'PYQs',
      desc: 'Upload your first previous year paper or study notes.',
      earned: stats.pyqCount >= 1,
      progress: Math.min(stats.pyqCount, 1),
      target: 1
    },
    {
      id: 'pyq-champion',
      icon: '🏆',
      name: 'PYQ Champion',
      category: 'PYQs',
      desc: 'Share 5 or more PYQs to help juniors ace exams.',
      earned: stats.pyqCount >= 5,
      progress: Math.min(stats.pyqCount, 5),
      target: 5
    },
    {
      id: 'exam-lifesaver',
      icon: '⚡',
      name: 'Exam Lifesaver',
      category: 'Impact',
      desc: 'Reach 25 total downloads on your uploaded papers.',
      earned: stats.pyqDownloads >= 25,
      progress: Math.min(stats.pyqDownloads, 25),
      target: 25
    },
    {
      id: 'helpful-solver',
      icon: '💡',
      name: 'Helpful Solver',
      category: 'Knowledge',
      desc: 'Write 3+ Q&A answers or earn 5+ helpful upvotes.',
      earned: stats.answerCount >= 3 || stats.helpfulLikes >= 5,
      progress: Math.min(Math.max(stats.answerCount, stats.helpfulLikes), stats.helpfulLikes >= stats.answerCount ? 5 : 3),
      target: stats.helpfulLikes >= stats.answerCount ? 5 : 3
    },
    {
      id: 'top-contributor',
      icon: '🌟',
      name: 'Useful Info Star',
      category: 'Knowledge',
      desc: 'Receive 15+ upvotes across your campus questions & answers.',
      earned: stats.helpfulLikes >= 15,
      progress: Math.min(stats.helpfulLikes, 15),
      target: 15
    },
    {
      id: 'campus-active',
      icon: '🔥',
      name: 'Active Voice',
      category: 'Activity',
      desc: 'Stay active with 5+ combined posts, answers, PYQs, or chats.',
      earned: totalActivity >= 5,
      progress: Math.min(totalActivity, 5),
      target: 5
    },
    {
      id: 'curious-mind',
      icon: '❓',
      name: 'Conversation Starter',
      category: 'Activity',
      desc: 'Post your first question in Campus Queries.',
      earned: stats.discussionCount >= 1,
      progress: Math.min(stats.discussionCount, 1),
      target: 1
    },
    {
      id: 'verified-profile',
      icon: '✅',
      name: 'Campus Identity',
      category: 'Profile',
      desc: 'Complete your branch, semester, and bio.',
      earned: profileComplete,
      progress: [user.branch, user.semester, user.bio].filter(Boolean).length,
      target: 3
    }
  ];
}

router.get('/:username', optionalAuth, async (req, res) => {
  const uname = toStr(req.params.username, 30).trim();
  const user = await User.findOne({ username: uname }).select('-password -avatarPublicId').lean();
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const [
    discussionCount,
    pyqCount,
    pyqDownloadAgg,
    discussionImpactAgg,
    answerImpactAgg,
    chatCount,
    recentPyqs,
    recentDiscussionsRaw
  ] = await Promise.all([
    Discussion.countDocuments({ author: user.username }),
    PYQ.countDocuments({ uploadedBy: user._id }),
    PYQ.aggregate([
      { $match: { uploadedBy: user._id } },
      { $group: { _id: null, totalDownloads: { $sum: { $ifNull: ['$downloads', 0] } } } }
    ]),
    Discussion.aggregate([
      { $match: { author: user.username } },
      { $group: { _id: null, likes: { $sum: { $size: { $ifNull: ['$likes', []] } } } } }
    ]),
    Discussion.aggregate([
      { $match: { 'comments.author': user.username } },
      { $unwind: '$comments' },
      { $match: { 'comments.author': user.username } },
      {
        $group: {
          _id: null,
          answers: { $sum: 1 },
          likes: { $sum: { $size: { $ifNull: ['$comments.likes', []] } } }
        }
      }
    ]),
    ChatMessage.countDocuments({ username: user.username }),
    PYQ.find({ uploadedBy: user._id })
      .sort({ createdAt: -1 })
      .limit(6)
      .select('title branch subject year semester examType downloads fileName createdAt')
      .lean(),
    Discussion.find({ author: user.username })
      .sort({ createdAt: -1 })
      .limit(6)
      .select('title content likes comments createdAt')
      .lean()
  ]);

  const stats = {
    discussionCount,
    pyqCount,
    pyqDownloads: pyqDownloadAgg[0]?.totalDownloads || 0,
    answerCount: answerImpactAgg[0]?.answers || 0,
    helpfulLikes: (discussionImpactAgg[0]?.likes || 0) + (answerImpactAgg[0]?.likes || 0),
    chatCount
  };

  const recentDiscussions = recentDiscussionsRaw.map((d) => ({
    _id: String(d._id),
    title: d.title,
    content: (d.content || '').slice(0, 140),
    likesCount: (d.likes || []).length,
    answersCount: (d.comments || []).length,
    createdAt: d.createdAt
  }));

  const badges = computeBadges(user, stats);
  const own = Boolean(req.user && req.user.username === user.username);

  res.json({
    username: user.username,
    branch: user.branch,
    semester: user.semester,
    year: user.year,
    // Enrollment numbers are personal data — only their owner gets them back.
    ...(own ? { enrollmentNo: user.enrollmentNo } : {}),
    bio: user.bio,
    avatarUrl: user.avatarUrl,
    joinedAt: user.createdAt,
    stats,
    badges,
    recentPyqs,
    recentDiscussions
  });
});

router.put('/', authMiddleware, actionRate('light'), async (req, res) => {
  const { branch, semester, year, enrollmentNo, bio } = req.body;
  const fields = { bio, branch, enrollmentNo };
  for (const value of Object.values(fields)) {
    if (typeof value === 'string' && value && containsAbuse(value)) {
      return res.status(400).json({ error: 'Please keep it respectful — profile blocked.' });
    }
  }
  const update = {};
  if (branch !== undefined) update.branch = String(branch).slice(0, 50).trim();
  if (semester !== undefined) {
    if (semester === '' || semester === null) update.semester = null;
    else {
      const n = Number(semester);
      if (!Number.isInteger(n) || n < 1 || n > 8) return res.status(400).json({ error: 'Semester must be 1–8.' });
      update.semester = n;
    }
  }
  if (year !== undefined) update.year = String(year).slice(0, 20).trim();
  if (enrollmentNo !== undefined) update.enrollmentNo = String(enrollmentNo).slice(0, 50).trim();
  if (bio !== undefined) update.bio = String(bio).slice(0, 200).trim();
  const saved = await User.findByIdAndUpdate(req.user.id, update, { new: true, runValidators: true }).select('-password -avatarPublicId');
  res.json(saved);
});

router.post('/avatar', authMiddleware, actionRate('upload'), upload.single('avatar'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image.' });
  if (!storageEnabled()) return res.status(500).json({ error: 'File storage is not configured.' });
  let up;
  try {
    up = await uploadBuffer(req.file.buffer, { folder: 'campusconnect/avatars', filename: req.file.originalname });
  } catch (e) {
    console.error('Avatar upload failed:', e.message);
    return res.status(500).json({ error: 'Upload failed. Try again.' });
  }
  const user = await User.findById(req.user.id);
  if (!user) return res.status(401).json({ error: 'Account no longer exists.' });
  const oldPublicId = user.avatarPublicId;
  const oldUrl = user.avatarUrl;
  user.avatarUrl = up.url;
  user.avatarPublicId = up.publicId;
  // Save first: if the DB write fails we must not delete the avatar that is
  // still referenced by the account.
  await user.save();
  try {
    if (oldPublicId) {
      await destroyFile(oldPublicId, 'image'); // old Cloudinary avatar
    } else if (oldUrl && oldUrl.startsWith('/uploads')) {
      const rel = oldUrl.replace(/^\/uploads\/?/, '');
      const resolved = path.resolve(UPLOADS_ROOT, rel);
      if (resolved.startsWith(UPLOADS_ROOT + path.sep)) fs.unlink(resolved, () => {});
    }
  } catch (e) {
    // Cleanup failure must not fail the upload — the new avatar is already saved.
    console.error('Old avatar cleanup failed:', e.message);
  }
  res.json({ avatarUrl: user.avatarUrl });
});

module.exports = router;
