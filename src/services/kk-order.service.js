const KkOrder = require('../db/models/KkOrder');

// Ближайшая пятница 21:30 МСК (UTC+3)
function nextFriday2130Msk() {
  const now = new Date();
  const mskNow = new Date(now.getTime() + 3 * 60 * 60 * 1000);

  const day = mskNow.getUTCDay(); // 0=Sun..5=Fri
  let daysUntilFriday = (5 - day + 7) % 7;
  const candidate = new Date(mskNow);
  candidate.setUTCDate(mskNow.getUTCDate() + daysUntilFriday);
  candidate.setUTCHours(21, 30, 0, 0);

  if (candidate.getTime() <= mskNow.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 7);
  }

  // обратно в UTC
  return new Date(candidate.getTime() - 3 * 60 * 60 * 1000);
}

class KkOrderService {
  async createOrder(userId, username, percent, quantity) {
    return KkOrder.create({
      userId,
      username,
      percent,
      quantity,
      status: 'active',
      expiresAt: nextFriday2130Msk()
    });
  }

  async listActive(page = 0, limit = 5) {
    const total = await KkOrder.countDocuments({ status: 'active' });
    const items = await KkOrder.find({ status: 'active' })
      .sort({ createdAt: -1 })
      .skip(page * limit)
      .limit(limit);
    return { items, total };
  }

  async listUserOrders(userId, page = 0, limit = 5) {
    const total = await KkOrder.countDocuments({ userId, status: 'active' });
    const items = await KkOrder.find({ userId, status: 'active' })
      .sort({ createdAt: -1 })
      .skip(page * limit)
      .limit(limit);
    return { items, total };
  }

  async getOrder(id) {
    return KkOrder.findById(id);
  }

  async cancelOrder(id, userId) {
    const order = await KkOrder.findById(id);
    if (!order) throw new Error('Заказ не найден');
    if (order.userId !== userId) throw new Error('Нет доступа');
    if (order.status !== 'active') throw new Error('Заказ уже неактивен');
    order.status = 'cancelled';
    await order.save();
    return order;
  }

  async markResponded(id, responderId) {
    const order = await KkOrder.findById(id);
    if (!order) throw new Error('Заказ не найден');
    if (order.status !== 'active') throw new Error('Заказ уже неактивен');
    if (!order.respondedBy.includes(responderId)) {
      order.respondedBy.push(responderId);
      await order.save();
    }
    return order;
  }

  async cleanupExpired() {
    const res = await KkOrder.deleteMany({ expiresAt: { $lte: new Date() } });
    return res.deletedCount || 0;
  }
}

module.exports = new KkOrderService();
module.exports.nextFriday2130Msk = nextFriday2130Msk;
