const User = require('../db/models/User');

const POINTS = {
  SALE: 10,
  PURCHASE: 5,
  NO_BIDS: -5,
  WARNING: -15
};

class PointsService {
  async addPoints(userId, amount, reason = null) {
    const delta = Number(amount) || 0;
    await User.updateOne(
      { telegramId: userId },
      { $inc: { points: delta }, $set: { updatedAt: new Date() } }
    );
    return delta;
  }

  async removePoints(userId, amount, reason = null) {
    const delta = -Math.abs(Number(amount) || 0);
    await User.updateOne(
      { telegramId: userId },
      { $inc: { points: delta, penalties: 1 }, $set: { updatedAt: new Date(), lastPenaltyAt: new Date() } }
    );
    return delta;
  }

  async awardForSale(userId, amount) {
    const points = POINTS.SALE;
    await User.updateOne(
      { telegramId: userId },
      { $inc: { points, successfulSales: 1, totalSales: 1 }, $set: { updatedAt: new Date() } }
    );
    return points;
  }

  async penalizeFailedSale(userId) {
    await User.updateOne(
      { telegramId: userId },
      { $inc: { points: POINTS.NO_BIDS, failedSales: 1 }, $set: { updatedAt: new Date() } }
    );
    return POINTS.NO_BIDS;
  }

  async awardForPurchase(userId, amount) {
    const points = POINTS.PURCHASE;
    await User.updateOne(
      { telegramId: userId },
      { $inc: { points, successfulPurchases: 1, totalPurchases: 1 }, $set: { updatedAt: new Date() } }
    );
    return points;
  }

  async addPenalty(userId, reason) {
    await User.updateOne(
      { telegramId: userId },
      { $inc: { penalties: 1, points: POINTS.WARNING }, $set: { lastPenaltyAt: new Date(), auctionBanReason: reason } }
    );
  }

  async getBalance(userId) {
    const user = await User.findOne({ telegramId: userId });
    return user?.points || 0;
  }

  async getTopSellers(limit = 10) {
    return User.find()
      .sort({ successfulSales: -1, totalSales: -1 })
      .limit(limit)
      .select('username telegramId points totalSales successfulSales');
  }
}

module.exports = new PointsService();
module.exports.POINTS = POINTS;
