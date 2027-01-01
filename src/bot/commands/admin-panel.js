const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, replaceInterface, getAdminPanelText } = require('./_utils');

const ACTIVE_PAGE_SIZE = 5;

function escapeHtml(text) {
  if (text === undefined || text === null) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function renderActiveAuctionsPage(ctx, page = 0) {
  const total = await Auction.countDocuments({ status: 'active' });
  if (!total) return replaceInterface(ctx, 'Нет активных.', keyboards.adminPanelKeyboard());

  const maxPage = Math.max(0, Math.ceil(total / ACTIVE_PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);

  const active = await Auction.find({ status: 'active' })
    .sort({ createdAt: -1 })
    .skip(safePage * ACTIVE_PAGE_SIZE)
    .limit(ACTIVE_PAGE_SIZE);

  let msg = `<b>🟢 Активные аукционы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;

  for (const a of active) {
    const seller = await User.findOne({ telegramId: a.userId });
    const sellerInfo = seller?.username ? `@${escapeHtml(seller.username)}` : `ID ${a.userId}`;
    const link = a.channelPostUrl || '';
    const lot = escapeHtml(a.data?.name || a.data?.species || 'Аукцион');
    const currency = escapeHtml(a.data?.currency || '');
    const bid = escapeHtml(a.currentBidDisplay || a.currentBid || a.data?.startPrice || '0');
    const leader = a.currentLeader
      ? (a.currentLeader.username ? `@${escapeHtml(a.currentLeader.username)}` : `ID ${a.currentLeader.userId}`)
      : 'нет ставок';

    msg += `📦 <b>${lot}</b>\n👤 Автор: ${sellerInfo}\n💰 Ставка: ${bid} ${currency}\n🏆 Лидер: ${leader}\n📅 Конец: ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n`;
    if (link) msg += `🔗 <a href="${escapeHtml(link)}">Перейти к посту</a>\n`;
    msg += `\n`;
  }

  await replaceInterface(ctx, msg, { parse_mode: 'HTML', disable_web_page_preview: true, ...keyboards.adminPanelKeyboard() });
}

bot.hears('👑 Админ-панель', async (ctx) => {
  if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано');
  await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

bot.action('admin_panel_back', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  try { await ctx.deleteMessage(); } catch (e) {}
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

bot.hears('📝 Ожидают проверки', async (ctx) => {
  if (!isAdmin(ctx)) return;
  let removed = 0;
  try {
    const banned = await User.find({ isAuctionBanned: true }).distinct('telegramId');
    if (banned.length) {
      const r = await AuctionDraft.deleteMany({ userId: { $in: banned }, status: 'pending_review' });
      removed = r.deletedCount || 0;
    }
  } catch (e) {}
  const pending = await AuctionDraft.find({ status: 'pending_review' }).sort({ createdAt: -1 }).limit(10);
  if (!pending.length) {
    const text = removed > 0 ? `Нет аукционов на проверке.\n🧹 Удалено: ${removed}` : 'Нет аукционов на проверке.';
    return replaceInterface(ctx, text, keyboards.adminPanelKeyboard());
  }
  let header = `📝 <b>На проверке:</b> ${pending.length}\n`;
  if (removed > 0) header += `🧹 Удалено: ${removed}\n`;
  header += '\n';
  await ctx.reply(header, { parse_mode: 'HTML' });

  for (const d of pending) {
    const u = await User.findOne({ telegramId: d.userId });
    const cat = d.category === 'horse' ? '🐴 Лошадь' : d.category === 'accessory' ? '💍 Аксессуар' : '🧪 Зелье';
    const name = d.data?.species || d.data?.name || 'Без названия';
    const text =
      `🆔 #${d._id.toString().slice(-6)} | ${cat}\n` +
      `📦 ${name}\n` +
      `👤 @${u?.username || 'нет'} | ${d.userId}\n` +
      `📅 ${moment(d.createdAt).format('DD.MM.YYYY HH:mm')}`;
    const kb = Markup.inlineKeyboard([
      [Markup.button.callback('✅ Одобрить', `admin_approve_${d._id}`), Markup.button.callback('❌ Отклонить', `admin_reject_${d._id}`)],
      [Markup.button.callback('📋 Параметры', `admin_check_params_${d._id}`)],
      [Markup.button.callback('✏️ На доработку', `admin_revision_${d._id}`)]
    ]);
    try { await ctx.telegram.sendMessage(ctx.chat.id, text, kb); } catch (e) {}
  }
});

bot.hears('🟢 Активные аукционы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await renderActiveAuctionsPage(ctx, 0);
});

bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return replaceInterface(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());
  let msg = `🚫 <b>Заблокированные:</b> ${banned.length}\n\n`;
  banned.forEach((u, i) => {
    msg += `${i + 1}. @${u.username || 'нет'} | ${u.telegramId}\nПричина: ${u.auctionBanReason || 'не указана'}\nДо: ${u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда'}\n\n`;
  });
  await replaceInterface(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

bot.hears('📋 Логи модерации', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return replaceInterface(ctx, 'Нет логов.', keyboards.adminPanelKeyboard());
  let msg = '<b>📋 Последние действия:</b>\n\n';
  for (const l of logs) {
    const admin = await User.findOne({ telegramId: l.adminId });
    msg += `👮 @${admin?.username || l.adminId}\n🔧 ${l.action}\n${l.targetUserId ? `🎯 ${l.targetUserId}\n` : ''}${l.reason ? `📝 ${l.reason}\n` : ''}📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await replaceInterface(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

bot.hears('⚠️ Варн', async (ctx) => { if (!isAdmin(ctx)) return; ctx.session.adminWarnMode = true; await ctx.reply('⚠️ Введите: <code>ID причина</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } }); });
bot.hears('➕ Баллы', async (ctx) => { if (!isAdmin(ctx)) return; ctx.session.adminPointsMode = 'add'; await ctx.reply('➕ Введите: <code>ID сумма [причина]</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } }); });
bot.hears('➖ Баллы', async (ctx) => { if (!isAdmin(ctx)) return; ctx.session.adminPointsMode = 'remove'; await ctx.reply('➖ Введите: <code>ID сумма [причина]</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } }); });

bot.on('text', async (ctx, next) => {
  const isPoints = !!ctx.session?.adminPointsMode;
  const isWarn = !!ctx.session?.adminWarnMode;
  if (!isPoints && !isWarn) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  if (!isAdmin(ctx)) { delete ctx.session.adminPointsMode; delete ctx.session.adminWarnMode; return next(); }
  try {
    if (isPoints) {
      const mode = ctx.session.adminPointsMode; delete ctx.session.adminPointsMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10), amount = parseInt(parts[1], 10), reason = parts.slice(2).join(' ') || null;
      if (!uid || !amount) return ctx.reply('❌ Формат: ID сумма [причина]');
      const pointsService = require('../../services/points.service');
      if (mode === 'add') await pointsService.addPoints(uid, amount, reason);
      else await pointsService.removePoints(uid, amount, reason);
      await replyWithKeyboard(ctx, `✅ Готово. Пользователь ${uid}, ${mode === 'add' ? '+' : '−'}${Math.abs(amount)} баллов.`, keyboards.adminPanelKeyboard());
      return;
    }
    if (isWarn) {
      delete ctx.session.adminWarnMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10), reason = parts.slice(1).join(' ') || '';
      if (!uid) return ctx.reply('❌ Формат: ID причина');
      const warningsService = require('../../services/warnings.service');
      const r = await warningsService.addWarning(uid, ctx.from.id, reason);
      await replyWithKeyboard(ctx, `✅ Варн выдан ${uid}. Активных: ${r.activeCount}${r.autoBanned ? '\n🚫 Автобан на месяц' : ''}`, keyboards.adminPanelKeyboard());
      try { await ctx.telegram.sendMessage(uid, `⚠️ Вам выдан варн.\nПричина: ${reason || 'не указана'}\nСрок: 3 недели.`); } catch (e) {}
      return;
    }
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
