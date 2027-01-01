const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { isAdmin, replaceInterface, replyWithKeyboard, clearUiMessages, sendUiInline, getAdminPanelText } = require('./_utils');

const ACTIVE_PAGE_SIZE = 5;

function escapeHtml(text) { return String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

async function renderActiveAuctionsPage(ctx, page = 0) {
  const total = await Auction.countDocuments({ status: 'active' });
  if (!total) return replaceInterface(ctx, 'Нет активных.', keyboards.adminPanelKeyboard());
  const maxPage = Math.max(0, Math.ceil(total / ACTIVE_PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const active = await Auction.find({ status: 'active' }).sort({ createdAt: -1 }).skip(safePage * ACTIVE_PAGE_SIZE).limit(ACTIVE_PAGE_SIZE);
  let msg = `<b>🟢 Активные аукционы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  for (const a of active) {
    const seller = await User.findOne({ telegramId: a.userId });
    const sellerInfo = seller?.username ? `@${escapeHtml(seller.username)}` : `ID ${a.userId}`;
    const link = a.channelPostUrl || '';
    msg += `📦 <b>${escapeHtml(a.data?.name || a.data?.species || 'Аукцион')}</b>\n👤 ${sellerInfo}\n💰 ${escapeHtml(a.currentBidDisplay || a.currentBid || a.data?.startPrice || '0')} ${escapeHtml(a.data?.currency || '')}\n🏆 ${a.currentLeader ? (a.currentLeader.username ? '@' + escapeHtml(a.currentLeader.username) : 'ID ' + a.currentLeader.userId) : 'нет ставок'}\n📅 ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n`;
    if (link) msg += `🔗 <a href="${escapeHtml(link)}">Перейти к посту</a>\n`;
    msg += '\n';
  }
  const buttons = [];
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `admin_active_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `admin_active_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `admin_active_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('👑 В админ-панель', 'admin_panel_back')]);
  await clearUiMessages(ctx);
  await sendUiInline(ctx, msg, { parse_mode: 'HTML', disable_web_page_preview: true, ...Markup.inlineKeyboard(buttons) });
}

bot.hears('👑 Админ-панель', async (ctx) => { if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано'); await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard()); });
bot.hears('📝 Ожидают проверки', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await clearUiMessages(ctx);
  let removed = 0;
  try { const banned = await User.find({ isAuctionBanned: true }).distinct('telegramId'); if (banned.length) { const r = await AuctionDraft.deleteMany({ userId: { $in: banned }, status: 'pending_review' }); removed = r.deletedCount || 0; } } catch (e) {}
  const pending = await AuctionDraft.find({ status: 'pending_review' }).sort({ createdAt: -1 }).limit(10);
  if (!pending.length) return replaceInterface(ctx, removed ? `Нет аукционов на проверке.\n🧹 Удалено: ${removed}` : 'Нет аукционов на проверке.', keyboards.adminPanelKeyboard());
  for (const d of pending) {
    const u = await User.findOne({ telegramId: d.userId });
    const cat = d.category === 'horse' ? '🐴 Лошадь' : d.category === 'accessory' ? '💍 Аксессуар' : '🧪 Зелье';
    const text = `🆔 #${d._id.toString().slice(-6)} | ${cat}\n📦 ${d.data?.species || d.data?.name || 'Без названия'}\n👤 @${u?.username || 'нет'} | ${d.userId}\n📅 ${moment(d.createdAt).format('DD.MM.YYYY HH:mm')}`;
    const kb = Markup.inlineKeyboard([[Markup.button.callback('✅ Одобрить', `admin_approve_${d._id}`), Markup.button.callback('❌ Отклонить', `admin_reject_${d._id}`)], [Markup.button.callback('📋 Параметры', `admin_check_params_${d._id}`)], [Markup.button.callback('✏️ На доработку', `admin_revision_${d._id}`)]]);
    try { await ctx.telegram.sendMessage(ctx.chat.id, text, kb); } catch (e) {}
  }
});
bot.hears('🟢 Активные аукционы', async (ctx) => { if (!isAdmin(ctx)) return; await renderActiveAuctionsPage(ctx, 0); });
bot.action(/^admin_active_page_(\d+)$/, async (ctx) => { if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔'); await ctx.answerCbQuery(); await renderActiveAuctionsPage(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^admin_active_refresh_(\d+)$/, async (ctx) => { if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔'); await ctx.answerCbQuery(); await renderActiveAuctionsPage(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action('admin_panel_back', async (ctx) => { if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔'); await ctx.answerCbQuery(); await clearUiMessages(ctx); await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard()); });

bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await clearUiMessages(ctx);
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return replaceInterface(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());
  let msg = `🚫 <b>Заблокированные:</b> ${banned.length}\n\n`;
  banned.forEach((u, i) => { msg += `${i + 1}. @${u.username || 'нет'} | ${u.telegramId}\nПричина: ${u.auctionBanReason || 'не указана'}\nДо: ${u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда'}\n\n`; });
  await sendUiInline(ctx, msg, { parse_mode: 'HTML', ...keyboards.adminPanelKeyboard() });
});

bot.hears('📋 Логи модерации', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await clearUiMessages(ctx);
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return replaceInterface(ctx, 'Нет логов.', keyboards.adminPanelKeyboard());
  let msg = '<b>📋 Последние действия:</b>\n\n';
  for (const l of logs) { const admin = await User.findOne({ telegramId: l.adminId }); msg += `👮 @${admin?.username || l.adminId}\n🔧 ${l.action}\n${l.targetUserId ? `🎯 ${l.targetUserId}\n` : ''}${l.reason ? `📝 ${l.reason}\n` : ''}📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`; }
  await sendUiInline(ctx, msg, { parse_mode: 'HTML', ...keyboards.adminPanelKeyboard() });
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
      const parts = text.split(/\s+/); const uid = parseInt(parts[0], 10), amount = parseInt(parts[1], 10), reason = parts.slice(2).join(' ') || null;
      if (!uid || !amount) return ctx.reply('❌ Формат: ID сумма [причина]');
      const pointsService = require('../../services/points.service');
      if (mode === 'add') await pointsService.addPoints(uid, amount, reason); else await pointsService.removePoints(uid, amount, reason);
      await replaceInterface(ctx, `✅ Готово. Пользователь ${uid}, ${mode === 'add' ? '+' : '−'}${Math.abs(amount)} баллов.`, keyboards.adminPanelKeyboard());
      return;
    }
    if (isWarn) {
      delete ctx.session.adminWarnMode;
      const parts = text.split(/\s+/); const uid = parseInt(parts[0], 10), reason = parts.slice(1).join(' ') || '';
      if (!uid) return ctx.reply('❌ Формат: ID причина');
      const warningsService = require('../../services/warnings.service');
      const r = await warningsService.addWarning(uid, ctx.from.id, reason);
      await replaceInterface(ctx, `✅ Варн выдан ${uid}. Активных: ${r.activeCount}${r.autoBanned ? '\n🚫 Автобан на месяц' : ''}`, keyboards.adminPanelKeyboard());
      try { await ctx.telegram.sendMessage(uid, `⚠️ Вам выдан варн.\nПричина: ${reason || 'не указана'}\nСрок: 3 недели.`); } catch (e) {}
      return;
    }
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
