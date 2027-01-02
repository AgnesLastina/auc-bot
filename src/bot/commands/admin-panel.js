const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { isAdmin, escapeHtml, replaceInterface, sendScreen, getAdminPanelText } = require('./_utils');

const ACTIVE_PAGE_SIZE = 5;

bot.action('admin_panel_back', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), { ...keyboards.adminPanelInlineKeyboard() });
});

bot.action('admin_active_0', async (ctx) => { await ctx.answerCbQuery(); await renderActive(ctx, 0); });
bot.action(/^admin_active_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderActive(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^admin_active_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderActive(ctx, parseInt(ctx.match[1], 10) || 0); });

async function renderActive(ctx, page) {
  const total = await Auction.countDocuments({ status: 'active' });
  if (!total) return replaceInterface(ctx, 'Нет активных.', { ...keyboards.adminPanelInlineKeyboard() });
  const maxPage = Math.max(0, Math.ceil(total / ACTIVE_PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  const active = await Auction.find({ status: 'active' }).sort({ createdAt: -1 }).skip(safePage * ACTIVE_PAGE_SIZE).limit(ACTIVE_PAGE_SIZE);

  let msg = `<b>🟢 Активные аукционы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  for (const a of active) {
    const seller = await User.findOne({ telegramId: a.userId });
    const sellerInfo = seller?.username ? `@${escapeHtml(seller.username)}` : `ID ${a.userId}`;
    msg += `📦 <b>${escapeHtml(a.data?.name || a.data?.species || 'Аукцион')}</b>\n` +
      `👤 Автор: ${sellerInfo}\n` +
      `💰 Ставка: ${escapeHtml(a.currentBidDisplay || a.currentBid || a.data?.startPrice || '0')} ${escapeHtml(a.data?.currency || '')}\n` +
      `🏆 Лидер: ${a.currentLeader ? (a.currentLeader.username ? '@' + escapeHtml(a.currentLeader.username) : 'ID ' + a.currentLeader.userId) : 'нет ставок'}\n` +
      `📅 Конец: ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  const buttons = [];
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `admin_active_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `admin_active_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `admin_active_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('◀️ В админ-панель', 'admin_panel_back')]);
  await replaceInterface(ctx, msg, { ...Markup.inlineKeyboard(buttons) });
}

bot.action('admin_pending', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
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
    const text = removed ? `Нет аукционов на проверке.\n🧹 Удалено: ${removed}` : 'Нет аукционов на проверке.';
    return replaceInterface(ctx, text, { ...keyboards.adminPanelInlineKeyboard() });
  }
  let msg = `<b>📝 На проверке:</b> ${pending.length}\n`;
  if (removed) msg += `🧹 Удалено: ${removed}\n`;
  msg += '\n';
  const buttons = [];
  pending.forEach((d, i) => {
    const cat = d.category === 'horse' ? '🐴' : d.category === 'accessory' ? '💍' : '🧪';
    msg += `${i + 1}. ${cat} ${escapeHtml(d.data?.species || d.data?.name || 'Без названия')}\n👤 @${escapeHtml(d.userId)}\n\n`;
    buttons.push([Markup.button.callback(`Модерировать #${i + 1}`, `admin_moderate_${d._id}`)]);
  });
  buttons.push([Markup.button.callback('◀️ В админ-панель', 'admin_panel_back')]);
  await replaceInterface(ctx, msg, { ...Markup.inlineKeyboard(buttons) });
});

bot.action(/^admin_moderate_(.+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  const d = await AuctionDraft.findById(ctx.match[1]);
  if (!d) return ctx.reply('❌ Черновик не найден');
  const u = await User.findOne({ telegramId: d.userId });
  const cat = d.category === 'horse' ? '🐴 Лошадь' : d.category === 'accessory' ? '💍 Аксессуар' : '🧪 Зелье';
  const text =
    `🆔 #${d._id.toString().slice(-6)} | ${cat}\n` +
    `📦 ${escapeHtml(d.data?.species || d.data?.name || 'Без названия')}\n` +
    `👤 @${escapeHtml(u?.username || 'нет')} | ${d.userId}\n` +
    `📅 ${moment(d.createdAt).format('DD.MM.YYYY HH:mm')}`;
  await replaceInterface(ctx, text, { ...keyboards.adminModerationKeyboard(d._id) });
});

bot.action('admin_banned', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return replaceInterface(ctx, 'Нет заблокированных.', { ...keyboards.adminPanelInlineKeyboard() });
  let msg = `<b>🚫 Заблокированные:</b> ${banned.length}\n\n`;
  const buttons = [];
  banned.forEach((u, i) => {
    msg += `${i + 1}. @${escapeHtml(u.username || 'нет')} | ${u.telegramId}\nПричина: ${escapeHtml(u.auctionBanReason || 'не указана')}\nДо: ${u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда'}\n\n`;
    if (i < 15) buttons.push([Markup.button.callback(`♻️ Разблокировать #${i + 1}`, `unban_${u.telegramId}`)]);
  });
  buttons.push([Markup.button.callback('◀️ В админ-панель', 'admin_panel_back')]);
  await replaceInterface(ctx, msg, { ...Markup.inlineKeyboard(buttons) });
});

bot.action(/^unban_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  const uid = parseInt(ctx.match[1], 10);
  await ctx.answerCbQuery();
  try {
    const u = await User.findOne({ telegramId: uid });
    if (!u || !u.isAuctionBanned) return ctx.reply('Не заблокирован');
    await User.updateOne({ telegramId: uid }, { isAuctionBanned: false, auctionBanReason: null, auctionBanUntil: null });
    await ModerationLog.create({ adminId: ctx.from.id, targetUserId: uid, action: 'unban' }).catch(() => {});
    try { await ctx.telegram.sendMessage(uid, '✅ Ограничения сняты.'); } catch (e) {}
    await ctx.reply(`✅ Пользователь ${uid} разблокирован.`);
  } catch (e) { await ctx.reply('❌ Ошибка'); }
});

bot.action('admin_logs', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return replaceInterface(ctx, 'Нет логов.', { ...keyboards.adminPanelInlineKeyboard() });
  let msg = '<b>📋 Последние действия:</b>\n\n';
  for (const l of logs) {
    const admin = await User.findOne({ telegramId: l.adminId });
    msg += `👮 @${escapeHtml(admin?.username || l.adminId)}\n🔧 ${l.action}\n${l.targetUserId ? `🎯 ${l.targetUserId}\n` : ''}${l.reason ? `📝 ${escapeHtml(l.reason)}\n` : ''}📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await replaceInterface(ctx, msg, { ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В админ-панель', 'admin_panel_back')]]) });
});

// ✅ Варн/баллы — с кнопкой «Отменить»
bot.action('admin_warn', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
  await ctx.answerCbQuery();
  ctx.session.adminWarnMode = true;
  ctx.session.adminModeMsg = await ctx.reply(
    '⚠️ <b>Выдача варна</b>\n\nВведите: <code>ID причина</code>',
    { parse_mode: 'HTML', reply_markup: { force_reply: true, ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отменить', 'admin_action_cancel')]]).reply_markup } }
  ).then(m => m.message_id);
});

bot.action('admin_points_add', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
  await ctx.answerCbQuery();
  ctx.session.adminPointsMode = 'add';
  ctx.session.adminModeMsg = await ctx.reply(
    '➕ <b>Начисление баллов</b>\n\nВведите: <code>ID сумма [причина]</code>',
    { parse_mode: 'HTML', reply_markup: { force_reply: true, ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отменить', 'admin_action_cancel')]]).reply_markup } }
  ).then(m => m.message_id);
});

bot.action('admin_points_remove', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
  await ctx.answerCbQuery();
  ctx.session.adminPointsMode = 'remove';
  ctx.session.adminModeMsg = await ctx.reply(
    '➖ <b>Снятие баллов</b>\n\nВведите: <code>ID сумма [причина]</code>',
    { parse_mode: 'HTML', reply_markup: { force_reply: true, ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отменить', 'admin_action_cancel')]]).reply_markup } }
  ).then(m => m.message_id);
});

bot.action('admin_action_cancel', async (ctx) => {
  await ctx.answerCbQuery('Отменено');
  delete ctx.session.adminWarnMode;
  delete ctx.session.adminPointsMode;
  if (ctx.session.adminModeMsg) { try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.adminModeMsg); } catch (e) {} delete ctx.session.adminModeMsg; }
  try { await ctx.deleteMessage(); } catch (e) {}
});

bot.action('admin_settings', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
  await ctx.answerCbQuery();
  const settingsService = require('../../services/settings.service');
  const s = await settingsService.get();
  await replaceInterface(ctx, `⚙️ <b>Настройки бота</b>\n\nИзмените параметры кнопками ниже.`, { ...keyboards.botSettingsKeyboard(s) });
});

bot.on('text', async (ctx, next) => {
  const isPoints = !!ctx.session?.adminPointsMode;
  const isWarn = !!ctx.session?.adminWarnMode;
  if (!isPoints && !isWarn) return next();

  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  if (!isAdmin(ctx)) { delete ctx.session.adminPointsMode; delete ctx.session.adminWarnMode; return next(); }

  try {
    if (isPoints) {
      const mode = ctx.session.adminPointsMode;
      delete ctx.session.adminPointsMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10);
      const amount = parseInt(parts[1], 10);
      const reason = parts.slice(2).join(' ') || null;
      if (!uid || !amount) return ctx.reply('❌ Формат: ID сумма [причина]');
      const pointsService = require('../../services/points.service');
      if (mode === 'add') await pointsService.addPoints(uid, amount, reason);
      else await pointsService.removePoints(uid, amount, reason);
      await ModerationLog.create({ adminId: ctx.from.id, targetUserId: uid, action: 'edit', reason: (mode === 'add' ? '+' : '−') + Math.abs(amount) + ' баллов' + (reason ? `: ${reason}` : '') }).catch(() => {});
      try { await ctx.telegram.sendMessage(uid, `⭐ Ваши баллы изменены: ${mode === 'add' ? '+' : '−'}${Math.abs(amount)}${reason ? `\nПричина: ${reason}` : ''}`); } catch (e) {}
      if (ctx.session.adminModeMsg) { try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.adminModeMsg); } catch (e) {} delete ctx.session.adminModeMsg; }
      try { await ctx.deleteMessage(); } catch (e) {}
      await ctx.reply(`✅ Готово. Пользователь ${uid}, ${mode === 'add' ? '+' : '−'}${Math.abs(amount)} баллов.`);
      return;
    }
    if (isWarn) {
      delete ctx.session.adminWarnMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10);
      const reason = parts.slice(1).join(' ') || '';
      if (!uid) return ctx.reply('❌ Формат: ID причина');
      const warningsService = require('../../services/warnings.service');
      const r = await warningsService.addWarning(uid, ctx.from.id, reason);
      await ModerationLog.create({ adminId: ctx.from.id, targetUserId: uid, action: 'ban', reason: 'Варн: ' + (reason || 'без причины') }).catch(() => {});
      if (ctx.session.adminModeMsg) { try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.adminModeMsg); } catch (e) {} delete ctx.session.adminModeMsg; }
      try { await ctx.deleteMessage(); } catch (e) {}
      await ctx.reply(`✅ Варн выдан пользователю ${uid}. Активных варнов: ${r.activeCount}${r.autoBanned ? '\n🚫 Сработал автобан на месяц (5 варнов)' : ''}`);
      try { await ctx.telegram.sendMessage(uid, `⚠️ Вам выдан варн.\nПричина: ${reason || 'не указана'}\nСрок: 3 недели.`); } catch (e) {}
      return;
    }
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
