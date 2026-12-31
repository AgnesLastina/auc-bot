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

    // 2. Предыдущий лидер
    if (previousLeader?.userId && previousLeader.userId !== newLeaderId && !notified.has(previousLeader.userId)) {
      let msg = `<b>⚠️ Вашу ставку перебили!</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Новая ставка: ${escapeHtml(displayAmount)} ${currency}\n`;
      msg += `Лидер: @${newLeaderUsername}`;
      const ok = await safeSendMessage(previousLeader.userId, msg);
      console.log(`📨 Предыдущий лидер ${previousLeader.userId}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(previousLeader.userId);
    }

    // 3. Все участники ставок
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

    // 4. Watchers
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
    const seller = await User.findOne({ telegramId: auction.userId });
    let displayAmount = auction.currentBidDisplay || auction.currentBid;
    if (auction.endedBy === 'buyout' && auction.data?.autoBuyoutPrice) {
      displayAmount = auction.data.autoBuyoutPrice;
    }
    const auctionLink = auction.channelPostUrl || '';
    const winnerId = auction.currentLeader?.userId;
    const winnerUsername = escapeHtml(auction.currentLeader?.username || 'нет');
    const sellerId = auction.userId;
    const currency = escapeHtml(auction.data?.currency || '');
    const lotName = escapeHtml(auction.data?.name || auction.data?.species || 'Аукцион');

    console.log(`\n🏁 [END DEBUG] Аукцион ${auction._id} завершён | endedBy: ${auction.endedBy} | победитель: ${winnerId || 'нет'}`);
    console.log(`🏁 [END DEBUG] bids: ${(auction.bids || []).length}, watchers: ${(auction.watchers || []).length}`);

    const notified = new Set();

    // 1. Продавец
    if (sellerId && !notified.has(sellerId)) {
      try {
        const winnerInfo = auction.currentLeader
          ? `@${winnerUsername} | ${winnerId}`
          : 'нет ставок';

        let sellerMsg = `<b>🏁 Ваш аукцион завершён!</b>\n\n`;
        if (auctionLink) sellerMsg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
        sellerMsg += `Лот: ${lotName}\n`;
        if (auction.endedBy === 'buyout') sellerMsg += `<b>⚡ Автовыкуп</b>\n`;
        sellerMsg += `Победитель: ${winnerInfo}\nСумма: ${escapeHtml(displayAmount)} ${currency}`;

        const sellerButtons = [];
        if (auction.currentLeader) {
          sellerButtons.push([Markup.button.url('👤 Профиль победителя', `tg://user?id=${winnerId}`)]);
          sellerButtons.push([Markup.button.url('💬 Написать победителю', `tg://openmessage?user_id=${winnerId}`)]);
        }
        const ok = await safeSendMessage(sellerId, sellerMsg, sellerButtons.length ? Markup.inlineKeyboard(sellerButtons) : null);
        console.log(`📨 Продавец ${sellerId}: ${ok ? 'отправлено' : 'не отправлено'}`);
        notified.add(sellerId);
      } catch (e) { console.error('End seller error:', e.message); }
    }

    // 2. Победителю
    if (winnerId && !notified.has(winnerId)) {
      try {
        const sellerInfo = `@${seller?.username || 'нет'} | ${sellerId}`;
        let winnerMsg = `<b>🎉 Вы выиграли аукцион!</b>\n\n`;
        if (auctionLink) winnerMsg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
        winnerMsg += `Лот: ${lotName}\n`;
        if (auction.endedBy === 'buyout') winnerMsg += `<b>⚡ Автовыкуп</b>\n`;
        winnerMsg += `Сумма: ${escapeHtml(displayAmount)} ${currency}\nПродавец: ${sellerInfo}`;

        const winnerButtons = [
          [Markup.button.url('👤 Профиль продавца', `tg://user?id=${sellerId}`)],
          [Markup.button.url('💬 Написать продавцу', `tg://openmessage?user_id=${sellerId}`)]
        ];
        const ok = await safeSendMessage(winnerId, winnerMsg, Markup.inlineKeyboard(winnerButtons));
        console.log(`📨 Победитель ${winnerId}: ${ok ? 'отправлено' : 'не отправлено'}`);
        notified.add(winnerId);
      } catch (e) { console.error('End winner error:', e.message); }
    }

    // 3. Проигравшие участники
    const participantIds = new Set((auction.bids || []).map(b => b.userId));
    for (const uid of participantIds) {
      if (uid === winnerId || notified.has(uid)) continue;
      let msg = `<b>😔 Ваша ставка не выиграла</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Лот: ${lotName}\n`;
      msg += `Победитель: @${winnerUsername}\n`;
      msg += `Финальная ставка: ${escapeHtml(displayAmount)} ${currency}`;
      const ok = await safeSendMessage(uid, msg);
      console.log(`📨 Проигравший участник ${uid}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(uid);
    }

    // 4. Watchers (подписчики, не участвовавшие в ставках)
    const watcherIds = Array.isArray(auction.watchers) ? auction.watchers : [];
    for (const uid of watcherIds) {
      if (uid === winnerId || notified.has(uid)) continue;
      let msg = `<b>🏁 Аукцион завершён</b>\n\n`;
      if (auctionLink) msg += `<a href="${auctionLink}">🔗 Перейти к аукциону</a>\n\n`;
      msg += `Лот: ${lotName}\n`;
      msg += `Победитель: @${winnerUsername}\n`;
      msg += `Финальная ставка: ${escapeHtml(displayAmount)} ${currency}`;
      const ok = await safeSendMessage(uid, msg);
      console.log(`📨 Watcher ${uid}: ${ok ? 'отправлено' : 'не отправлено'}`);
      notified.add(uid);
    }
  }
}

module.exports = new NotificationService();
