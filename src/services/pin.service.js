const Auction = require('../db/models/Auction');
const User = require('../db/models/User');
const config = require('../config');

const PIN_PRICE = 50; // баллов за 1 день
const DAY_MS = 24 * 60 * 60 * 1000;

class PinService {
  async getPinPrice() { return PIN_PRICE; }

  async getUserPinDays(userId) {
    const u = await User.findOne({ telegramId: userId });
    return u?.pinDays || 0;
  }

  // Покупка закрепов в запас
  async buyPins(userId, days) {
    const n = parseInt(days, 10);
    if (!Number.isInteger(n) || n < 1) throw new Error('Некорректное количество дней');

    const u = await User.findOne({ telegramId: userId });
    if (!u) throw new Error('Пользователь не найден');

    const cost = n * PIN_PRICE;
    if ((u.points || 0) < cost) throw new Error(`Недостаточно баллов. Нужно ${cost}, у вас ${u.points || 0}`);

    u.points -= cost;
    u.pinDays = (u.pinDays || 0) + n;
    await u.save();

    return { days: n, cost, points: u.points, pinDays: u.pinDays };
  }

  // Текущий закреплённый аукцион (если есть)
  async getCurrentPinned() {
    return Auction.findOne({ pinStatus: 'pinned' }).sort({ pinUntil: 1 });
  }

  // Занять закреп при публикации
  async requestPin(auction, days) {
    const n = parseInt(days, 10);
    if (!Number.isInteger(n) || n < 1) throw new Error('Некорректное количество дней');

    const user = await User.findOne({ telegramId: auction.userId });
    if (!user) throw new Error('Пользователь не найден');
    if ((user.pinDays || 0) < n) throw new Error('Недостаточно дней закрепа в балансе');

    // Проверка: дней закрепа не больше длительности аукциона
    const endMs = new Date(auction.endDate).getTime();
    const startMs = Date.now();
    const durationDays = Math.ceil((endMs - startMs) / DAY_MS);
    if (n > durationDays) {
      throw new Error(`Нельзя закрепить на ${n} дн.: аукцион длится всего ${durationDays} дн.`);
    }

    user.pinDays -= n;
    await user.save();

    auction.pinRequested = true;
    auction.pinDays = n;

    const current = await this.getCurrentPinned();
    if (current && current._id.toString() !== auction._id.toString()) {
      auction.pinStatus = 'queued';
      auction.pinQueuedAt = new Date();
    } else {
      auction.pinStatus = 'queued'; // сразу попробуем закрепить в publish
      auction.pinQueuedAt = new Date();
    }

    await auction.save();
    return auction;
  }

  // Выполнить закреп (вызывается после публикации/освобождения)
  async processQueue(bot) {
    const current = await Auction.findOne({ pinStatus: 'pinned' });
    const now = new Date();

    if (current) {
      if (current.pinUntil && new Date(current.pinUntil) > now) {
        return; // ещё закреплён
      }
      // снимаем
      try {
        if (bot && current.channelMessageId) {
          await bot.telegram.unpinChatMessage(config.CHANNEL_ID, current.channelMessageId).catch(() => {});
        }
      } catch (e) {}
      current.pinStatus = 'done';
      await current.save();
    }

    // берём следующий из очереди
    const next = await Auction.findOne({ pinStatus: 'queued', status: 'active' }).sort({ pinQueuedAt: 1 });
    if (!next) return;

    try {
      if (bot && next.channelMessageId) {
        await bot.telegram.pinChatMessage(config.CHANNEL_ID, next.channelMessageId, { disable_notification: true });
      }
    } catch (e) {
      console.error('pin error:', e.message);
    }

    next.pinStatus = 'pinned';
    next.pinUntil = new Date(now.getTime() + (next.pinDays || 1) * DAY_MS);
    await next.save();

    // уведомить владельца
    try {
      if (bot) {
        await bot.telegram.sendMessage(
          next.userId,
          `📌 Ваш аукцион закреплён в канале!\n\nЗакреп действует до: ${next.pinUntil.toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} (МСК).`
        );
      }
    } catch (e) {}
  }
}

module.exports = new PinService();
module.exports.PIN_PRICE = PIN_PRICE;
module.exports.DAY_MS = DAY_MS;
