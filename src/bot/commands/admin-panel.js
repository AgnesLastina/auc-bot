const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, getAdminPanelText } = require('./_utils');

bot.hears('👑 Админ-панель', async (ctx) => {
  if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано');
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

// ============ ОЖИДАЮТ ПРОВЕРКИ ============
bot.hears('📝 Ожидают проверки', async (ctx) => {
  if (!isAdmin(ctx)) return;

  // Удаляем черновики забаненных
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
    const text = removed > 0
      ? `Нет аукционов на проверке.\n\n🧹 Удалено черновиков забаненных: ${removed}`
      : 'Нет аукционов на проверке.';
    return replyWithKeyboard(ctx, text, keyboards.adminPanelKeyboard());
  }

  // Заголовок
  let header = `📝 *На проверке:* ${pending.length}\n`;
  if (removed > 0) header += `🧹 Удалено черновиков забаненных: ${removed}\n`;
  header += '\n';
  await replyWithKeyboard(ctx, header, keyboards.adminPanelKeyboard());

  // Под каждым черновиком — отдельное сообщение с кнопками модерации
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
      [
        Markup.button.callback('✅ Одобрить', `admin_approve_${d._id}`),
        Markup.button.callback('❌ Отклонить', `admin_reject_${d._id}`)
      ],
      [Markup.button.callback('📋 Параметры', `admin_check_params_${d._id}`)],
      [Markup.button.callback('✏️ На доработку', `admin_revision_${d._id}`)]
    ]);

    try {
      await ctx.telegram.sendMessage(ctx.chat.id, text, kb);
    } catch (e) {}
  }
});

// ============ АКТИВНЫЕ ============
bot.hears('🟢 Активные аукционы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const active = await Auction.find({ status: 'active' }).sort({ createdAt: -1 }).limit(20);
  if (!active.length) return replyWithKeyboard(ctx, 'Нет активных.', keyboards.adminPanelKeyboard());
  let msg = '🟢 *Активные:*\n\n';
  for (const a of active) msg += `🆔 #${a._id.toString().slice(-6)}\n📦 ${a.data.name || a.data.species || 'Аукцион'}\n💰 ${a.currentBidDisplay || a.currentBid || 0}\n📅 ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n\n`;
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

// ============ ЗАБЛОКИРОВАННЫЕ (одним сообщением с кнопками) ============
bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return replyWithKeyboard(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());

  let msg = `🚫 *Заблокированные:* ${banned.length}\n\n`;
  const buttons = [];
  banned.forEach((u, i) => {
    const until = u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда';
    msg += `${i + 1}. @${u.username || 'нет'} | ${u.telegramId}\n   Причина: ${u.auctionBanReason || 'не указана'}\n   До: ${until}\n\n`;
    if (i < 15) {
      buttons.push([Markup.button.callback(`♻️ Разблокировать #${i + 1}`, `unban_${u.telegramId}`)]);
    }
  });
  if (banned.length > 15) msg += `… и ещё ${banned.length - 15}\n`;

  const m = await ctx.reply(msg, { parse_mode: 'Markdown', ...Markup.inlineKeyboard(buttons) });
  lastBotMsgId.set(ctx.from.id, m.message_id);
});

// ============ РАЗБЛОКИРОВАТЬ ============
bot.action(/^unban_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  const uid = parseInt(ctx.match[1]);

  try {
    const u = await User.findOne({ telegramId: uid });
    if (!u || !u.isAuctionBanned) return ctx.answerCbQuery('Не заблокирован');

    await User.updateOne({ telegramId: uid }, { isAuctionBanned: false, auctionBanReason: null, auctionBanUntil: null });

    await ModerationLog.create({
      adminId: ctx.from.id,
      targetUserId: uid,
      action: 'unban'
    });

    try { await ctx.telegram.sendMessage(uid, '✅ Ограничения сняты.'); } catch (e) {}

    // ✅ Безопасное редактирование сообщения
    try {
      const oldText = ctx.callbackQuery?.message?.text || '';
      const newText = oldText
        .replace(/🚫 \*Заблокированные\*[^\n]*/, '✅ *Разблокирован*')
        .replace(/♻️ Разблокировать[^\n]*/, '✅ *Разблокирован*');
      await ctx.editMessageText(newText || '✅ *Разблокирован*', { parse_mode: 'Markdown' });
    } catch (e) {
      try { await ctx.answerCbQuery('Разблокирован'); } catch (e2) {}
      return;
    }

    await ctx.answerCbQuery('Разблокирован');
  } catch (error) {
    console.error('Unban error:', error);
    await ctx.answerCbQuery('❌ Ошибка');
  }
});

// ============ ЛОГИ МОДЕРАЦИИ ============
bot.hears('📋 Логи модерации', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return replyWithKeyboard(ctx, 'Нет логов.', keyboards.adminPanelKeyboard());

  let msg = '📋 *Последние действия:*\n\n';
  for (const l of logs) {
    const admin = await User.findOne({ telegramId: l.adminId });
    let target = '';
    if (l.targetUserId) target = `🎯 Кому: ${l.targetUserId}\n`;
    else if (l.draftId) target = `📝 Черновик: #${l.draftId.toString().slice(-6)}\n`;
    else if (l.auctionId) target = `🟢 Аукцион: #${l.auctionId.toString().slice(-6)}\n`;

    msg += `👮 Админ: @${admin?.username || l.adminId}\n`;
    msg += `🔧 Действие: ${l.action}\n`;
    msg += target;
    if (l.reason) msg += `📝 Причина: ${l.reason}\n`;
    msg += `📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

module.exports = {};
