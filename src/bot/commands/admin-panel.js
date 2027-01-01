const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { isAdmin, renderScreen, getAdminPanelText } = require('./_utils');

function esc(t) { return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
const ACTIVE_PAGE_SIZE = 5;

bot.hears('👑 Админ-панель', async (ctx) => {
  if (!isAdmin(ctx)) return renderScreen(ctx, '⛔ Отказано', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  await renderScreen(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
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
    return renderScreen(ctx, text, keyboards.adminPanelKeyboard());
  }
  let text = `📝 <b>На проверке:</b> ${pending.length}\n`;
  if (removed > 0) text += `🧹 Удалено: ${removed}\n`;
  text += '\n';
  pending.forEach((d, i) => {
    const cat = d.category === 'horse' ? '🐴' : d.category === 'accessory' ? '💍' : '🧪';
    text += `${i + 1}. ${cat} ${esc(d.data?.species || d.data?.name || 'Без названия')}\n👤 ${d.userId}\n\n`;
  });
  text += 'Откройте нужный черновик в админ-чате для модерации.';
  await renderScreen(ctx, text, keyboards.adminPanelKeyboard());
});

bot.hears('🟢 Активные аукционы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await renderActive(ctx, 0);
});

async function renderActive(ctx, page) {
  const total = await Auction.countDocuments({ status: 'active' });
  if (!total) return renderScreen(ctx, 'Нет активных.', keyboards.adminPanelKeyboard());
  const maxPage = Math.max(0, Math.ceil(total / ACTIVE_PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const active = await Auction.find({ status: 'active' }).sort({ createdAt: -1 }).skip(safePage * ACTIVE_PAGE_SIZE).limit(ACTIVE_PAGE_SIZE);
  let msg = `<b>🟢 Активные</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  for (const a of active) {
    const seller = await User.findOne({ telegramId: a.userId });
    const sellerInfo = seller?.username ? `@${esc(seller.username)}` : `ID ${a.userId}`;
    msg += `📦 <b>${esc(a.data?.name || a.data?.species || 'Аукцион')}</b>\n👤 ${sellerInfo}\n💰 ${esc(a.currentBidDisplay || a.currentBid || a.data?.startPrice || '0')} ${esc(a.data?.currency || '')}\n🏆 ${a.currentLeader ? (a.currentLeader.username ? '@' + esc(a.currentLeader.username) : 'ID ' + a.currentLeader.userId) : 'нет ставок'}\n📅 ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await renderScreen(ctx, msg, Markup.keyboard([['◀️ Пред.', 'След. ▶️'], ['🔄 Обновить'], ['◀️ Назад']]).resize());
  ctx.session.adminActivePage = safePage;
}

bot.hears('◀️ Пред.', async (ctx) => { if (!isAdmin(ctx)) return; if (ctx.session?.adminActivePage > 0) await renderActive(ctx, ctx.session.adminActivePage - 1); });
bot.hears('След. ▶️', async (ctx) => { if (!isAdmin(ctx)) return; await renderActive(ctx, (ctx.session?.adminActivePage || 0) + 1); });
bot.hears('🔄 Обновить', async (ctx) => { if (!isAdmin(ctx)) return; if (ctx.session?.adminActivePage !== undefined) await renderActive(ctx, ctx.session.adminActivePage); });

bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return renderScreen(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());
  let msg = `🚫 <b>Заблокированные:</b> ${banned.length}\n\n`;
  banned.forEach((u, i) => {
    msg += `${i + 1}. @${u.username || 'нет'} | ${u.telegramId}\nПричина: ${u.auctionBanReason || 'не указана'}\nДо: ${u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда'}\n\n`;
  });
  await renderScreen(ctx, msg, keyboards.adminPanelKeyboard());
});

bot.hears('📋 Логи модерации', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return renderScreen(ctx, 'Нет логов.', keyboards.adminPanelKeyboard());
  let msg = '<b>📋 Последние действия:</b>\n\n';
  for (const l of logs) {
    const admin = await User.findOne({ telegramId: l.adminId });
    msg += `👮 @${admin?.username || l.adminId}\n🔧 ${l.action}\n${l.targetUserId ? `🎯 ${l.targetUserId}\n` : ''}${l.reason ? `📝 ${l.reason}\n` : ''}📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await renderScreen(ctx, msg, keyboards.adminPanelKeyboard());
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
      await renderScreen(ctx, `✅ Готово. Пользователь ${uid}, ${mode === 'add' ? '+' : '−'}${Math.abs(amount)} баллов.`, keyboards.adminPanelKeyboard());
      return;
    }
    if (isWarn) {
      delete ctx.session.adminWarnMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10), reason = parts.slice(1).join(' ') || '';
      if (!uid) return ctx.reply('❌ Формат: ID причина');
      const warningsService = require('../../services/warnings.service');
      const r = await warningsService.addWarning(uid, ctx.from.id, reason);
      await renderScreen(ctx, `✅ Варн выдан ${uid}. Активных: ${r.activeCount}${r.autoBanned ? '\n🚫 Автобан на месяц' : ''}`, keyboards.adminPanelKeyboard());
      try { await ctx.telegram.sendMessage(uid, `⚠️ Вам выдан варн.\nПричина: ${reason || 'не указана'}\nСрок: 3 недели.`); } catch (e) {}
      return;
    }
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
