const mongoose = require('mongoose');

const CONFESSION_CATEGORIES = [
  'Confession',
  'Advice',
  'Vent',
  'Crush',
  'Campus Life',
  'Unpopular Opinion'
];

const REACTION_KEYS = ['heart', 'laugh', 'shock', 'fire', 'hug'];

const replySchema = new mongoose.Schema({
  alias: { type: String, required: true, trim: true, maxlength: 40 },
  isOp: { type: Boolean, default: false },
  body: { type: String, required: true, trim: true, maxlength: 800 },
  // Server-only HMAC hash of the poster's anonymous browser token. Never exposed.
  authorHash: { type: String, required: true, select: false },
  upvotes: { type: [String], default: [], select: false }
}, { timestamps: true });

const confessionSchema = new mongoose.Schema({
  number: { type: Number, default: 1 },
  category: { type: String, enum: CONFESSION_CATEGORIES, default: 'Confession' },
  title: { type: String, default: '', trim: true, maxlength: 120 },
  body: { type: String, required: true, trim: true, maxlength: 2000 },
  alias: { type: String, required: true, trim: true, maxlength: 40 },
  // Strictly anonymous: no username or User ObjectId is ever stored.
  authorHash: { type: String, required: true, select: false },
  upvotes: { type: [String], default: [], select: false },
  reactions: {
    heart: { type: [String], default: [], select: false },
    laugh: { type: [String], default: [], select: false },
    shock: { type: [String], default: [], select: false },
    fire: { type: [String], default: [], select: false },
    hug: { type: [String], default: [], select: false }
  },
  replies: [replySchema],
  reports: { type: [String], default: [], select: false },
  hidden: { type: Boolean, default: false }
}, { timestamps: true });

confessionSchema.index({ hidden: 1, createdAt: -1 });
confessionSchema.index({ category: 1, hidden: 1, createdAt: -1 });

module.exports = {
  Confession: mongoose.model('Confession', confessionSchema),
  CONFESSION_CATEGORIES,
  REACTION_KEYS
};
