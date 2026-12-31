const mongoose = require('mongoose');

const LOG_TTL_DAYS = 60; // 2 месяца

const moderationLogSchema = new mongoose.Schema({
  draftId: { type: mongoose.Schema.Types.ObjectId, ref: 'AuctionDraft' },
  auctionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Auction' },
  adminId: { type: Number, required: true },
  targetUserId: { type: Number }, // кого затронуло действие (бан/разбан/одобрение и т.п.)
  action: {
    type: String,
    enum: ['approve', 'reject', 'revision', 'ban', 'unban', 'hide', 'cancel', 'edit', 'reset'],
    required: true
  },
  reason: String,
  meta: { type: Object }, // доп. данные (например, сколько удалено при reset)
  createdAt: { type: Date, default: Date.now },
  // ✅ Автоудаление через 2 месяца
  expiresAt: {
    type: Date,
    default: () => new Date(Date.now() + LOG_TTL_DAYS * 24 * 60 * 60 * 1000),
    index: { expires: 0 }
  }
});

moderationLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ModerationLog', moderationLogSchema);
module.exports.LOG_TTL_DAYS = LOG_TTL_DAYS;