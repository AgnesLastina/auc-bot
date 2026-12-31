const bot = require('../bot/bot');
const User = require('../db/models/User');
const { Markup } = require('telegraf');

const escapeHtml = (text) => {
  if (!text) return '';
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
};

async function safeSendMessage(userId, message, keyboard = null) {
  if (!userId) {
    console.error('❌ [NOTIFY DEBUG] userId пустой — пропуск');
    return false;
  }
  try {
    if (keyboard) {
      try {
        await bot.telegram.sendMessage(userId, message, {
          parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: keyboard.reply_markup
        });
        return true;
      } catch (err) {
        if (err.message.includes('BUTTON_USER_PRIVACY_RESTRICTED') || err.message.includes('BUTTON_URL_INVALID')) {
          await bot.telegram.sendMessage(userId, message, { parse_mode: 'HTML', disable_web_page_preview: true });
          return true;
        }
        throw err;
      }
    } else {
      await bot.telegram.sendMessage(userId, message, { parse_mode: 'HTML', disable_web_page_preview: true });
      return true;
    }
  } catch (e) {
    console.error(`❌ [NOTIFY DEBUG] Ошибка отправки ${userId}: ${e.message}`);
    return false;
  }
}

class NotificationService {
  async notifyNewBid(auction, previousLeader) {
    const displayAmount = auction.currentBidDisplay || auction.currentBid;
    const auctionLink = auction.channelPostUrl || '';
    const newLeaderId = auction.currentLeader?.userId;
    const newLeaderUsername = escapeHtml(auction.currentLeader?.username || 'нет');
    const sellerId = auction.userId;
    const currency = escapeHtml(auction.data?.currency || '');
    const lotName = escapeHtml(auction.data?.name || auction.data?.species || 'Аукцион');

    console.log(`\n🔥 [BID DEBUG] Аукцион ${auction._id} | новый лидер: ${newLeaderId} | продавец: ${sellerId}`);
    console.log(`🔥 [BID DEBUG] bids: ${(auction.bids || []).length}, watchers: ${(auction.watchers || []).length}, previousLeader: ${previousLeader?.userId || 'null'}`);

    const notified = new Set();

    // 1. Продавец
    if (sellerId && !notified.has(sellerId)) {
      let sellerMsg = `<b>💰 Новая ставка!</b>\n\n`;
      if (auctionLink) sellerMsg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      sellerMsg += `Ставка: ${escapeHtml(displayAmount)} ${currency}\n`;
      sellerMsg += `Участник: @${newLeaderUsername} | ${newLeaderId || ''}`;

      const sellerButtons = [];
      if (auction.currentLeader) {
        sellerButtons.push([Markup.button.url('👤 Профиль участника', `tg://user?id=${newLeaderId}`)]);
        sellerButtons.push([Markup.button.url('💬 Написать участнику', `tg://openmessage?user_id=${newLeaderId}`)]);
      }
      const keyboard = sellerButtons.length ? Markup.inlineKeyboard(sellerButtons) : null;

      const ok = await safeSendMessage(sellerId, sellerMsg, keyboard);
      console.log(`📨 Продавец ${sellerId}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(sellerId);
    }

    // 2. Предыдущий лидер (кого только что перебили)
    if (previousLeader?.userId && previousLeader.userId !== newLeaderId && !notified.has(previousLeader.userId)) {
      let msg = `<b>⚠️ Вашу ставку перебили!</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Новая ставка: ${escapeHtml(displayAmount)} ${currency}\n`;
      msg += `Лидер: @${newLeaderUsername}`;
      const ok = await safeSendMessage(previousLeader.userId, msg);
      console.log(`📨 Предыдущий лидер ${previousLeader.userId}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(previousLeader.userId);
    }

    // 3. Все участники ставок (кого перебили ранее)
    const participantIds = new Set((auction.bids || []).map(b => b.userId));
    for (const uid of participantIds) {
      if (uid === newLeaderId || notified.has(uid)) continue;
      let msg = `<b>⚠️ Вашу ставку перебили!</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Новая ставка: ${escapeHtml(displayAmount)} ${currency}\n`;
      msg += `Лидер: @${newLeaderUsername}`;
      const ok = await safeSendMessage(uid, msg);
      console.log(`📨 Участник ${uid}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(uid);
    }

    // 4. Watchers (подписчики)
    const watcherIds = Array.isArray(auction.watchers) ? auction.watchers : [];
    for (const uid of watcherIds) {
      if (uid === newLeaderId || notified.has(uid)) continue;
      let msg = `<b>🔔 Новая ставка на аукционе!</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Лот: ${lotName}\n`;
      msg += `Ставка: ${escapeHtml(displayAmount)} ${currency}\n`;
      msg += `Лидер: @${newLeaderUsername}`;
      const ok = await safeSendMessage(uid, msg);
      console.log(`📨 Watcher ${uid}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(uid);
    }
  }

  async notifyAuctionEnded(auction) {
    // ... оставь как было
  }
}

module.exports = new NotificationService();
