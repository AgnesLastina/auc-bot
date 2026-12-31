const mongoose = require('mongoose');

const botSettingsSchema = new mongoose.Schema({
  _id: { type: String, default: 'global' },
  publishMode: { type: String, enum: ['auto', 'manual'], default: 'manual' },
  autoVerify: { type: Boolean, default: true },
  // ✅ Чат для уведомлений об отменённых ставках
  cancelledBidsChatId: { type: String, default: null },
  updatedAt: { type: Date, default: Date.now },
  updatedBy: { type: Number }
});

module.exports = mongoose.model('BotSettings', botSettingsSchema);
