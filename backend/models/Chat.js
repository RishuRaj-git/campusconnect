const mongoose = require('mongoose');

const THIRTY_DAYS_SEC = 60 * 60 * 24 * 30; // 2,592,000 seconds

const reactionSchema = new mongoose.Schema({
  emoji: { type: String, required: true, maxlength: 16 },
  users: [{ type: String }]
}, { _id: false });

const pollOptionSchema = new mongoose.Schema({
  text: { type: String, required: true, maxlength: 80 },
  votes: [{ type: String }]
}, { _id: false });

const pollSchema = new mongoose.Schema({
  question: { type: String, required: true, maxlength: 180 },
  allowMultiple: { type: Boolean, default: false },
  options: { type: [pollOptionSchema], default: [] }
}, { _id: false });

const replyPreviewSchema = new mongoose.Schema({
  messageId: { type: String, default: '' },
  username: { type: String, default: '' },
  snippet: { type: String, default: '', maxlength: 140 }
}, { _id: false });

const chatReportSchema = new mongoose.Schema({
  reporter: { type: String, required: true, maxlength: 40 },
  reason: { type: String, required: true, maxlength: 80 },
  createdAt: { type: Date, default: Date.now }
}, { _id: false });

const chatMessageSchema = new mongoose.Schema({
  username: { type: String, required: true },
  kind: { type: String, enum: ['text', 'poll'], default: 'text' },
  message: { type: String, default: '', maxlength: 1000 },
  mentions: [{ type: String }],
  replyTo: { type: replyPreviewSchema, default: undefined },
  reactions: { type: [reactionSchema], default: [] },
  poll: { type: pollSchema, default: undefined },
  reports: { type: [chatReportSchema], default: [] },
  createdAt: { type: Date, default: Date.now, expires: THIRTY_DAYS_SEC } // 30-day TTL
});

const conversationSchema = new mongoose.Schema({
  participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  lastMessage: { type: String, default: '' },
  lastMessageAt: { type: Date, default: Date.now }
});
conversationSchema.index({ participants: 1, lastMessageAt: -1 });

const directMessageSchema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
  sender: { type: String, required: true },
  text: { type: String, default: '', maxlength: 2000 },
  // Optional file attachment (Cloudinary-hosted; never touches our disk).
  // Only publicIds issued by POST /dms/upload are accepted — clients can't
  // inject arbitrary URLs (phishing shield).
  fileUrl: { type: String },
  fileName: { type: String },
  publicId: { type: String },
  resourceType: { type: String },
  rawPublicId: { type: String }, // PDFs: download copy (see routes/pyq.js quirk)
  rawUrl: { type: String },
  createdAt: { type: Date, default: Date.now }
});
directMessageSchema.index({ conversationId: 1, createdAt: -1 });

const notificationSchema = new mongoose.Schema({
  recipient: { type: String, required: true },
  type: { type: String, enum: ['comment', 'like', 'dm', 'mention'], required: true },
  fromUser: { type: String, required: true },
  refId: { type: String, default: '' },
  text: { type: String, required: true },
  read: { type: Boolean, default: false },
  createdAt: { type: Date, default: Date.now, expires: THIRTY_DAYS_SEC } // 30 days
});
notificationSchema.index({ recipient: 1, createdAt: -1 });

module.exports = {
  THIRTY_DAYS_SEC,
  ChatMessage: mongoose.model('ChatMessage', chatMessageSchema),
  Conversation: mongoose.model('Conversation', conversationSchema),
  DirectMessage: mongoose.model('DirectMessage', directMessageSchema),
  Notification: mongoose.model('Notification', notificationSchema)
};
