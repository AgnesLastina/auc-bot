const User = require('../db/models/User');

const WARN_DAYS = 21; // 3 недели
const AUTO_BAN_WARNINGS = 5;
const AUTO_BAN_DAYS = 30;

class WarningsService {
  async addWarning(userId, adminId, reason) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + WARN_DAYS * 24 * 60 * 60 * 1000);

    const user = await User.findOne({ telegramId: userId });
    if (!user) throw new Error('Пользователь не найден');

    user.warnings.push({ adminId, reason: reason || '', createdAt: now, expiresAt });

    // считаем активные
    const active = user.warnings.filter(w => new Date(w.expiresAt) > now);

    let autoBanned = false;
    if (active.length >= AUTO_BAN_WARNINGS) {
      user.isAuctionBanned = true;
      user.auctionBanReason = 'Автобан: набрано 5 активных варнов';
      user.auctionBanUntil = new Date(now.getTime() + AUTO_BAN_DAYS * 24 * 60 * 60 * 1000);
      autoBanned = true;
    }

    await user.save();
    return { user, activeCount: active.length, autoBanned };
  }

  async listActiveWarnings(userId) {
    const user = await User.findOne({ telegramId: userId });
    if (!user) return [];
    const now = new Date();
    return user.warnings.filter(w => new Date(w.expiresAt) > now);
  }

  async listAllWarnings(userId) {
    const user = await User.findOne({ telegramId: userId });
    return user?.warnings || [];
  }

  // Очистка истёкших (cron)
  async cleanupExpired() {
    const now = new Date();
    const users = await User.find({ 'warnings.expiresAt': { $lte: now } });
    let total = 0;
    for (const u of users) {
      const before = u.warnings.length;
      u.warnings = u.warnings.filter(w => new Date(w.expiresAt) > now);
      total += before - u.warnings.length;
      await u.save();
    }
    return total;
  }
}

module.exports = new WarningsService();
module.exports.WARN_DAYS = WARN_DAYS;
module.exports.AUTO_BAN_WARNINGS = AUTO_BAN_WARNINGS;
module.exports.AUTO_BAN_DAYS = AUTO_BAN_DAYS;
