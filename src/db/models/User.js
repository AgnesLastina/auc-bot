const mongoose = require('mongoose');

const warningSchema = new mongoose.Schema({
  reason: { type: String, default: '' },
  adminId: { type: Number },
  createdAt: { type: Date, default: Date.now },
  expiresAt: { type: Date, required: true }
}, { _id: true });

const userSchema = new mongoose.Schema({
  telegramId: { type: Number, required: true, unique: true },
  username: { type: String },
  firstName: { type: String },
  lastName: { type: String },
  isAdmin: { type: Boolean, default: false },

  isAuctionBanned: { type: Boolean, default: false },
  auctionBanReason: { type: String },
  auctionBanUntil: { type: Date },

  notificationsEnabled: { type: Boolean, default: true },
  createdAt: { type: Date, default: Date.now },
  updatedAt: { type: Date, default: Date.now },

  // Баллы и статистика
  points: { type: Number, default: 0 },
  successfulSales: { type: Number, default: 0 },
  failedSales: { type: Number, default: 0 },
  successfulPurchases: { type: Number, default: 0 },
  totalSales: { type: Number, default: 0 },
  totalPurchases: { type: Number, default: 0 },
  penalties: { type: Number, default: 0 },
  lastPenaltyAt: Date,

  // Варны
  warnings: [{ type: warningSchema, default: [] }],

  // Закрепы (баланс в днях)
  pinDays: { type: Number, default: 0 }
});

userSchema.index({ telegramId: 1 });

module.exports = mongoose.model('User', userSchema);
