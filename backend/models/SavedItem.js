const mongoose = require('mongoose');

const SAVED_TYPES = ['discussion', 'pyq', 'teacher', 'confession'];

const savedItemSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  itemType: { type: String, enum: SAVED_TYPES, required: true },
  refId: { type: String, required: true, trim: true, maxlength: 64 },
  snapshot: {
    title: { type: String, default: '', trim: true, maxlength: 200 },
    subtitle: { type: String, default: '', trim: true, maxlength: 240 },
    meta: { type: String, default: '', trim: true, maxlength: 160 },
    link: { type: String, default: '/', trim: true, maxlength: 200 }
  }
}, { timestamps: true });

savedItemSchema.index({ userId: 1, itemType: 1, refId: 1 }, { unique: true });
savedItemSchema.index({ userId: 1, createdAt: -1 });

module.exports = {
  SavedItem: mongoose.model('SavedItem', savedItemSchema),
  SAVED_TYPES
};
