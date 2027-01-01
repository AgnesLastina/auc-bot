const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const config = require('../../config');
const moment = require('moment');
const { Markup } = require('telegraf');
const keyboards = require('../keyboards/main');
const { isAdmin, replaceInterface } = require('./_utils');

const PAGE_SIZE = 5;

async function showParticipations(ctx, page = 0) {
  const all = await Auction.find({ 'bids.userId': ctx.from.id, status: 'active' }).sort({ endDate: 1 });
  if (!all.length) {
    return replaceInterface(ctx, 'Вы пока не участвуете ни в одном аукционе.', {
      ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В главное меню', 'nav_main')]])
    });
  }

  const maxPage = Math.max(0, Math.ceil(all.length / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const slice = all.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);

  const map = {};
  let text = `<b>🎯 Ваши активные участия</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;

  slice.forEach((a, i) => {
    const gi = safePage * PAGE_SIZE + i + 1;
    map[gi] = a._id.toString();
    const myBid = a.bids.filter(b => b.userId === ctx.from.id).sort((x, y) => y.amount - x.amount)[0];
    const isLead = a.currentLeader?.userId === ctx.from.id;
    text += `${gi}. ${isLead ? '👑' : '💰'} ${a.data.name || a.data.species || 'Аукцион'}\n` +
      `   Ваша ставка: ${myBid?.originalText || myBid?.amount || 0}\n` +
      `   Текущая: ${a.currentBidDisplay || a.currentBid || a.data.startPrice || '0'} ${a.data.currency || ''}\n\n`;
  });

  ctx.session.participationMap = map;
  ctx.session.participationPage = safePage;

  const buttons = [];
  const row = [];
  slice.forEach((a, i) => {
    const gi = safePage * PAGE_SIZE + i + 1;
    row.push(Markup.button.callback(`${gi}`, `participation_${gi}`));
    if (row.length === 3) { buttons.push(row.slice()); row.length = 0; }
  });
  if (row.length) buttons.push(row);

  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `participation_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `participation_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `participation_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('◀️ В главное меню', 'nav_main')]);

  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
}

async function showMyAuctions(ctx) {
  const auctions = await Auction.find({ userId: ctx.from.id, status: 'active' }).sort({ createdAt: -1 });
  if (!auctions.length) {
    return replaceInterface(ctx, 'У вас нет активных аукционов.', {
      ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В главное меню', 'nav_main')]])
    });
  }

  let text = `<b>📋 Ваши активные аукционы:</b>\n\n`;
  const map = {}; let idx = 1;
  for (const cat of ['horse', 'accessory', 'potion']) {
    const list = auctions.filter(a => a.category === cat);
    if (!list.length) continue;
    const title = cat === 'horse' ? '🎠 <b>Лошадь</b>' : cat === 'accessory' ? '👘 <b>Аксессуар</b>' : '🍷 <b>Зелье</b>';
    text += `${title}:\n\n`;
    for (const a of list) {
      const bid = a.currentBidDisplay || a.currentBid || a.data.startPrice || '0';
      map[idx] = a._id.toString();
      text += `${idx}. 🟢 ${a.data.species || a.data.name || 'Неизвестно'}\n   Ставка: ${bid} ${a.data.currency || ''}\n\n`;
      idx++;
    }
  }
  ctx.session.myAuctionsMap = map;

  const buttons = [];
  for (let i = 1; i <= idx - 1; i++) buttons.push([Markup.button.callback(`Аукцион #${i}`, `my_auction_${i}`)]);
  buttons.push([Markup.button.callback('◀️ В главное меню', 'nav_main')]);

  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
}

bot.action(/^participation_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await showParticipations(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^participation_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await showParticipations(ctx, parseInt(ctx.match[1], 10) || 0); });

bot.action(/^participation_(\d+)$/, async (ctx) => {
  const gi = parseInt(ctx.match[1], 10);
  const id = (ctx.session?.participationMap || {})[gi];
  await ctx.answerCbQuery();
  if (!id) return ctx.reply('❌ Не найден');
  const a = await Auction.findById(id);
  if (!a) return ctx.reply('❌ Не найден');

  let text = `💰 <b>СТАВКА</b>\n\nЛот: ${a.data.name || a.data.species || 'Аукцион'}\nТекущая ставка: ${a.currentBidDisplay || a.currentBid || a.data.startPrice || '0'} ${a.data.currency || ''}\n`;
  if (a.data.autoBuyout === 'да' && a.data.autoBuyoutPrice) text += `⚡ Автовыкуп: ${a.data.autoBuyoutPrice} ${a.data.currency || ''}\n`;
  text += `Минимальный шаг: ${a.data.minStep || 'не указан'}\n`;

  await replaceInterface(ctx, text, {
    ...Markup.inlineKeyboard([
      [Markup.button.callback('❌ Отменить ставку', `cancel_bid_from_participation_${id}`), Markup.button.callback('🔔 Подписаться', `watch_from_participation_${id}`)],
      [Markup.button.callback('◀️ Назад', `participation_page_${ctx.session?.participationPage || 0}`)]
    ])
  });
});

bot.action(/^cancel_bid_from_participation_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  await require('../handlers/bids').handleCancelBid(ctx, ctx.match[1]);
});

bot.action(/^watch_from_participation_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  await require('../handlers/bids').handleWatch(ctx, ctx.match[1]);
});

bot.action(/^my_auction_(\d+)$/, async (ctx) => {
  const id = (ctx.session?.myAuctionsMap || {})[parseInt(ctx.match[1])];
  await ctx.answerCbQuery();
  if (!id) return ctx.reply('❌ Не найден');
  const a = await Auction.findById(id);
  if (!a) return ctx.reply('❌ Не найден');
  const bid = a.currentBidDisplay || a.currentBid || a.data.startPrice || '0';
  const link = a.channelPostUrl || `https://t.me/c/${config.CHANNEL_ID.toString().replace('-100', '')}/${a.channelMessageId}`;
  let text = `<b>📋 Аукцион #${a._id.toString().slice(-6)}</b>\n\nЛот: ${a.data.name || a.data.species || 'Неизвестно'}\nТекущая ставка: ${bid} ${a.data.currency || ''}\nСтатус: ${a.status}`;
  if (link) text += `\n\n🔗 ${link}`;

  const buttons = [[Markup.button.callback('❌ Отменить аукцион', `cancel_my_auction_${a._id}`)]];
  if (a.data.earlyEnd === 'да' && a.status === 'active' && a.bids?.length > 0) {
    buttons.push([Markup.button.callback('⏰ Завершить досрочно', `early_end_auction_${a._id}`)]);
  }
  buttons.push([Markup.button.callback('◀️ Назад', 'nav_my_auctions')]);
  buttons.push([Markup.button.callback('◀️ В главное меню', 'nav_main')]);

  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
  ctx.session.myAuctionIndex = parseInt(ctx.match[1], 10);
});

bot.action(/^cancel_my_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery();
  if (!a) return ctx.reply('❌ Не найден');
  let text = `<b>📋 Отмена аукциона</b>\n\nНа этом аукционе нет ставок.\nОтмена пройдёт без штрафа.\n\nВы уверены?`;
  if (a.bids?.length > 0) {
    const uniqueBidders = [...new Set(a.bids.map(b => b.userId))];
    const names = await Promise.all(uniqueBidders.map(async uid => `@${(await User.findOne({ telegramId: uid }))?.username || uid}`));
    const banDate = moment(Date.now() + 3 * 24 * 60 * 60 * 1000).format('DD.MM.YYYY в HH:mm');
    text = `<b>⚠️ ВНИМАНИЕ!</b>\n\nВы собираетесь отменить аукцион:\n📊 Ставок: <b>${a.bids.length}</b>\n👥 Участников: <b>${uniqueBidders.length}</b>\n👤 Участники: ${names.join(', ')}\n\n<b>ШТРАФ:</b>\n🚫 Бан на 3 дня (до ${banDate})\n⚠️ Варн на 3 недели\n➖ −15 баллов\n\nВы уверены?`;
  }
  await replaceInterface(ctx, text, {
    ...Markup.inlineKeyboard([
      [Markup.button.callback(a.bids?.length > 0 ? '✅ Да, отменить (штраф)' : '✅ Да, отменить', `confirm_cancel_auction_${a._id}`)],
      [Markup.button.callback('❌ Нет', `my_auction_${ctx.session.myAuctionIndex || 1}`)]
    ])
  });
});

bot.action(/^confirm_cancel_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery();
  if (!a) return ctx.reply('❌ Не найден');
  const hadBids = a.bids?.length > 0;
  if (hadBids) {
    const warningsService = require('../../services/warnings.service');
    const pointsService = require('../../services/points.service');
    await User.updateOne({ telegramId: a.userId }, {
      isAuctionBanned: true,
      auctionBanReason: 'Отмена аукциона со ставками',
      auctionBanUntil: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
    });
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
        await ctx.telegram.sendMessage(uid, `🚫 <b>Аукцион отменён продавцом</b>\n\nЛот: ${a.data.name || a.data.species || 'Аукцион'}\n\nВаша ставка аннулирована.`, { parse_mode: 'HTML' });
      } catch (e) {}
    }
  } catch (e) {}

  await replaceInterface(ctx, '✅ Аукцион отменён.', {
    ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В главное меню', 'nav_main')]])
  });
});

bot.action(/^early_end_auction_(.+)$/, async (ctx) => {
  const a = await Auction.findById(ctx.match[1]);
  await ctx.answerCbQuery();
  if (!a) return ctx.reply('❌ Не найден');
  if (!a.currentLeader) return ctx.reply('❌ Нет ставок');
  a.status = 'ended'; a.endedBy = 'seller'; await a.save();
  const schedulerService = require('../../services/scheduler.service');
  await schedulerService.updateChannelPost(a);
  await require('../../services/notification.service').notifyAuctionEnded(a);
  await replaceInterface(ctx, '✅ Аукцион завершён досрочно.', {
    ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В главное меню', 'nav_main')]])
  });
});

module.exports = { showParticipations, showMyAuctions };
