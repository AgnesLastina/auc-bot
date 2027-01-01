const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const config = require('../../config');
const moment = require('moment');
const { Markup } = require('telegraf');
const keyboards = require('../keyboards/main');
const { lastBotMsgId, isAdmin, replyWithKeyboard } = require('./_utils');

const PARTICIPATION_PAGE_SIZE = 5;

async function renderParticipationsPage(ctx, page = 0) {
  const all = await Auction.find({ 'bids.userId': ctx.from.id, status: 'active' }).sort({ endDate: 1 });
  if (!all.length) {
    const text = 'Вы пока не участвуете ни в одном аукционе.';
    if (ctx.callbackQuery) {
      try { await ctx.editMessageText(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('❌ Закрыть', 'close_my_auctions')]]) }); return; }
      catch (e) { if (e.message?.includes('message is not modified')) return; }
    }
    const msg = await ctx.reply(text, Markup.inlineKeyboard([[Markup.button.callback('❌ Закрыть', 'close_my_auctions')]]));
    lastBotMsgId.set(ctx.from.id, msg.message_id);
    return;
  }

  const maxPage = Math.max(0, Math.ceil(all.length / PARTICIPATION_PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const slice = all.slice(safePage * PARTICIPATION_PAGE_SIZE, safePage * PARTICIPATION_PAGE_SIZE + PARTICIPATION_PAGE_SIZE);

  const map = {};
  let message = `🎯 <b>Ваши активные участия</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;

  slice.forEach((a, i) => {
    const globalIdx = safePage * PARTICIPATION_PAGE_SIZE + i + 1;
    map[globalIdx] = a._id.toString();
    const myBid = a.bids.filter(b => b.userId === ctx.from.id).sort((x,y)=>y.amount-x.amount)[0];
    const isLead = a.currentLeader?.userId === ctx.from.id;
    message += `${globalIdx}. ${isLead ? '👑' : '💰'} ${a.data.name || a.data.species || 'Аукцион'}\n` +
      `   Ваша ставка: ${myBid?.originalText || myBid?.amount || 0}\n` +
      `   Текущая: ${a.currentBidDisplay || a.currentBid || a.data.startPrice || '0'} ${a.data.currency || ''}\n\n`;
  });

  ctx.session.participationMap = map;
  ctx.session.participationPage = safePage;

  const buttons = [];
  const row = [];
  slice.forEach((a, i) => {
    const globalIdx = safePage * PARTICIPATION_PAGE_SIZE + i + 1;
    row.push(Markup.button.callback(`${globalIdx}`, `participation_${globalIdx}`));
    if (row.length === 3) { buttons.push(row.slice()); row.length = 0; }
  });
  if (row.length) buttons.push(row);

  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `participation_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `participation_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);

  buttons.push([Markup.button.callback('🔄 Обновить', `participation_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('❌ Закрыть', 'close_my_auctions')]);

  const kb = Markup.inlineKeyboard(buttons);

  if (ctx.callbackQuery) {
    try { await ctx.editMessageText(message, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb }); return; }
    catch (e) { if (e.message?.includes('message is not modified')) return; }
  }
  const msg = await ctx.reply(message, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
}

bot.hears('🎯 Активные участия', async (ctx) => {
  try { await renderParticipationsPage(ctx, 0); } catch (e) { await replyWithKeyboard(ctx, 'Ошибка.'); }
});

bot.action(/^participation_page_(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const page = parseInt(ctx.match[1], 10) || 0;
  await renderParticipationsPage(ctx, page);
});

bot.action(/^participation_refresh_(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const page = parseInt(ctx.match[1], 10) || 0;
  await renderParticipationsPage(ctx, page);
});

bot.action(/^participation_(\d+)$/, async (ctx) => {
  const idx = parseInt(ctx.match[1], 10);
  const id = (ctx.session?.participationMap || {})[idx];
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  if (!id) return replyWithKeyboard(ctx, '❌ Не найден');
  const a = await Auction.findById(id);
  if (!a) return replyWithKeyboard(ctx, '❌ Не найден');

  let text = `💰 *СТАВКА*\n\nЛот: ${a.data.name || a.data.species || 'Аукцион'}\nТекущая ставка: ${a.currentBidDisplay || a.currentBid || a.data.startPrice || '0'} ${a.data.currency || ''}\n`;
  if (a.data.autoBuyout === 'да' && a.data.autoBuyoutPrice) text += `⚡ Автовыкуп: ${a.data.autoBuyoutPrice} ${a.data.currency || ''}\n`;
  text += `Минимальный шаг: ${a.data.minStep || 'не указан'}\n`;

  ctx.session.selectedParticipationId = id;
  const msg = await ctx.reply(text, { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отменить ставку', `cancel_bid_from_participation_${id}`)], [Markup.button.callback('🔔 Подписаться', `watch_from_participation_${id}`)], [Markup.button.callback('◀️ Назад', 'active_participations_back')]]) });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
});

bot.action('active_participations_back', async (ctx) => {
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  await renderParticipationsPage(ctx, ctx.session?.participationPage || 0);
});

bot.action(/^cancel_bid_from_participation_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery(); await ctx.deleteMessage();
  await require('../handlers/bids').handleCancelBid(ctx, ctx.match[1]);
});

bot.action(/^watch_from_participation_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery(); await ctx.deleteMessage();
  await require('../handlers/bids').handleWatch(ctx, ctx.match[1]);
});

bot.hears('📋 Мои аукционы', async (ctx) => {
  try {
    const auctions = await Auction.find({ userId: ctx.from.id, status: 'active' }).sort({ createdAt: -1 });
    if (!auctions.length) {
      const msg = await ctx.reply('У вас нет активных аукционов.', Markup.inlineKeyboard([[Markup.button.callback('❌ Закрыть', 'close_my_auctions')]]));
      return lastBotMsgId.set(ctx.from.id, msg.message_id);
    }
    let message = '📋 *Ваши активные аукционы:*\n\n';
    const auctionMap = {}; let idx = 1;
    for (const cat of ['horse', 'accessory', 'potion']) {
      const list = auctions.filter(a => a.category === cat);
      if (!list.length) continue;
      const title = cat === 'horse' ? '🎠 *Лошадь*' : cat === 'accessory' ? '👘 *Аксессуар*' : '🍷 *Зелье*';
      message += `${title}:\n\n`;
      for (const a of list) {
        const bid = a.currentBidDisplay || a.currentBid || a.data.startPrice || '0';
        auctionMap[idx] = a._id.toString();
        message += `${idx}. 🟢 ${a.data.species || a.data.name || 'Неизвестно'}\n   Ставка: ${bid} ${a.data.currency || ''}\n   ID: #${a._id.toString().slice(-6)}\n\n`;
        idx++;
      }
    }
    ctx.session.myAuctionsMap = auctionMap;
    await replyWithKeyboard(ctx, message, { parse_mode: 'Markdown', disable_web_page_preview: true, ...Markup.inlineKeyboard([[Markup.button.callback('📌 Выбрать', 'select_my_auction')], [Markup.button.callback('❌ Закрыть', 'close_my_auctions')]]) });
  } catch (e) { await replyWithKeyboard(ctx, 'Произошла ошибка.'); }
});

bot.action('close_my_auctions', async (ctx) => {
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.action('select_my_auction', async (ctx) => {
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  const count = Object.keys(ctx.session?.myAuctionsMap || {}).length;
  if (!count) return replyWithKeyboard(ctx, 'У вас нет активных аукционов.');
  const buttons = [];
  for (let i = 1; i <= count; i++) buttons.push([Markup.button.callback(`${i}`, `my_auction_${i}`)]);
  buttons.push([Markup.button.callback('❌ Закрыть', 'close_my_auctions')]);
  const msg = await ctx.reply('Выберите номер аукциона:', Markup.inlineKeyboard(buttons));
  lastBotMsgId.set(ctx.from.id, msg.message_id);
});

bot.action(/^my_auction_(\d+)$/, async (ctx) => {
  const id = (ctx.session?.myAuctionsMap || {})[parseInt(ctx.match[1])];
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  if (!id) return replyWithKeyboard(ctx, '❌ Не найден');
  const a = await Auction.findById(id);
  if (!a) return replyWithKeyboard(ctx, '❌ Не найден');
  const bid = a.currentBidDisplay || a.currentBid || a.data.startPrice || '0';
  const link = a.channelPostUrl || `https://t.me/c/${config.CHANNEL_ID.toString().replace('-100', '')}/${a.channelMessageId}`;
  let text = `📋 *Аукцион #${a._id.toString().slice(-6)}*\n\nЛот: ${a.data.name || a.data.species || 'Неизвестно'}\nТекущая ставка: ${bid} ${a.data.currency || ''}\nСтатус: ${a.status}\n\n[🔗 Перейти](${link})`;
  const btns = [[Markup.button.callback('❌ Отменить аукцион', `cancel_my_auction_${a._id}`)]];
  if (a.data.earlyEnd === 'да' && a.status === 'active' && a.bids?.length > 0) btns.push([Markup.button.callback('⏰ Завершить досрочно', `early_end_auction_${a._id}`)]);
  btns.push([Markup.button.callback('◀️ Назад', 'select_my_auction')], [Markup.button.callback('❌ Закрыть', 'close_my_auctions')]);
  const msg = await ctx.reply(text, { parse_mode: 'Markdown', disable_web_page_preview: true, ...Markup.inlineKeyboard(btns) });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
  ctx.session.myAuctionIndex = parseInt(ctx.match[1]);
});

bot.action(/^cancel_my_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  if (!a) return replyWithKeyboard(ctx, '❌ Не найден');
  let text = `📋 *Отмена аукциона*\n\nНа этом аукционе нет ставок.\nОтмена пройдёт без штрафа.\n\nВы уверены?`;
  if (a.bids?.length > 0) {
    const uniqueBidders = [...new Set(a.bids.map(b => b.userId))];
    const names = await Promise.all(uniqueBidders.map(async uid => `@${(await User.findOne({ telegramId: uid }))?.username || uid}`));
    const banDate = moment(Date.now() + 3 * 24 * 60 * 60 * 1000).format('DD.MM.YYYY в HH:mm');
    text = `⚠️ *ВНИМАНИЕ!*\n\nВы собираетесь отменить аукцион:\n📊 Ставок: *${a.bids.length}*\n👥 Участников: *${uniqueBidders.length}*\n👤 Участники: ${names.join(', ')}\n\n*ШТРАФ:*\n🚫 Бан на 3 дня (до ${banDate})\n⚠️ Варн на 3 недели\n➖ −15 баллов\n\nВы уверены?`;
  }
  const msg = await ctx.reply(text, { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback(a.bids?.length > 0 ? '✅ Да, отменить (штраф)' : '✅ Да, отменить', `confirm_cancel_auction_${a._id}`)], [Markup.button.callback('❌ Нет', `my_auction_${ctx.session.myAuctionIndex || 1}`)]]) });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
});

bot.action(/^confirm_cancel_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  if (!a) return replyWithKeyboard(ctx, '❌ Не найден');

  const hadBids = a.bids?.length > 0;

  if (hadBids) {
    const warningsService = require('../../services/warnings.service');
    const pointsService = require('../../services/points.service');

    await User.updateOne(
      { telegramId: a.userId },
      {
        isAuctionBanned: true,
        auctionBanReason: 'Отмена аукциона со ставками',
        auctionBanUntil: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
      }
    );

    try { await warningsService.addWarning(a.userId, ctx.from.id, 'Отмена аукциона со ставками'); } catch (e) {}
    try { await pointsService.removePoints(a.userId, 15, 'Отмена аукциона со ставками'); } catch (e) {}

    try {
      await ModerationLog.create({
        auctionId: a._id,
        adminId: a.userId,
        targetUserId: a.userId,
        action: 'ban',
        reason: 'Отмена аукциона со ставками'
      });
    } catch (e) {}
  }

  a.status = 'cancelled';
  await a.save();
  const schedulerService = require('../../services/scheduler.service');
  await schedulerService.updateChannelPost(a);

  try {
    const participantIds = new Set((a.bids || []).map(b => b.userId));
    for (const uid of participantIds) {
      if (uid === a.userId) continue;
      try {
        await ctx.telegram.sendMessage(
          uid,
          `🚫 *Аукцион отменён продавцом*\n\nЛот: ${a.data.name || a.data.species || 'Аукцион'}\n\nВаша ставка аннулирована.`,
          { parse_mode: 'Markdown' }
        );
      } catch (e) {}
    }
  } catch (e) {}

  await replyWithKeyboard(ctx, '✅ Аукцион отменён.');
});

bot.action(/^early_end_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery(); try { await ctx.deleteMessage(); } catch (e) {}
  if (!a) return replyWithKeyboard(ctx, '❌ Не найден');
  if (!a.currentLeader) return replyWithKeyboard(ctx, '❌ Нет ставок');
  a.status = 'ended'; a.endedBy = 'seller'; await a.save();
  const schedulerService = require('../../services/scheduler.service');
  await schedulerService.updateChannelPost(a);
  await require('../../services/notification.service').notifyAuctionEnded(a);
  await replyWithKeyboard(ctx, '✅ Аукцион завершён досрочно.');
});

module.exports = {};
