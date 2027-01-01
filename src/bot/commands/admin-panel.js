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

const ACTIVE_PAGE_SIZE = 5;

function escapeHtml(text) {
  if (text === undefined || text === null) return '';
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function renderActiveAuctionsPage(ctx, page = 0) {
  const total = await Auction.countDocuments({ status: 'active' });
  if (!total) {
    const text = 'Нет активных.';
    if (ctx.callbackQuery) {
      try { await ctx.editMessageText(text, { parse_mode: 'HTML' }); return; }
      catch (e) { if (e.message?.includes('message is not modified')) return; }
    }
    return replyWithKeyboard(ctx, text, keyboards.adminPanelKeyboard());
  }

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

    msg += `📦 <b>${lot}</b>\n`;
    msg += `👤 Автор: ${sellerInfo}\n`;
    msg += `💰 Ставка: ${bid} ${currency}\n`;
    msg += `🏆 Лидер: ${leader}\n`;
    msg += `📅 Конец: ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n`;
    if (link) msg += `🔗 <a href="${escapeHtml(link)}">Перейти к посту</a>\n`;
    msg += `\n`;
  }

  const buttons = [];
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `admin_active_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `admin_active_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);

  buttons.push([Markup.button.callback('🔄 Обновить', `admin_active_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('👑 В админ-панель', 'admin_panel_back')]);

  const kb = Markup.inlineKeyboard(buttons);

  if (ctx.callbackQuery) {
    try { await ctx.editMessageText(msg, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb }); return; }
    catch (e) { if (e.message?.includes('message is not modified')) return; }
  }

  const m = await ctx.reply(msg, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb });
  lastBotMsgId.set(ctx.from.id, m.message_id);

  // ✅ Возвращаем reply-клавиатуру админа, если её нет
  await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
}

// ============ АДМИН-ПАНЕЛЬ ============
bot.hears('👑 Админ-панель', async (ctx) => {
  if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано');
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

bot.action('admin_panel_back', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  try { await ctx.deleteMessage(); } catch (e) {}
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

// ============ ОЖИДАЮТ ПРОВЕРКИ ============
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
    const text = removed > 0
      ? `Нет аукционов на проверке.\n\n🧹 Удалено черновиков забаненных: ${removed}`
      : 'Нет аукционов на проверке.';
    return replyWithKeyboard(ctx, text, keyboards.adminPanelKeyboard());
  }

  let header = `📝 *На проверке:* ${pending.length}\n`;
  if (removed > 0) header += `🧹 Удалено черновиков забаненных: ${removed}\n`;
  header += '\n';
  await replyWithKeyboard(ctx, header, keyboards.adminPanelKeyboard());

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

    try { await ctx.telegram.sendMessage(ctx.chat.id, text, kb); } catch (e) {}
  }

  await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
});

// ============ АКТИВНЫЕ АУКЦИОНЫ ============
bot.hears('🟢 Активные аукционы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  await renderActiveAuctionsPage(ctx, 0);
});

bot.action(/^admin_active_page_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  const page = parseInt(ctx.match[1], 10) || 0;
  await renderActiveAuctionsPage(ctx, page);
});

bot.action(/^admin_active_refresh_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  await ctx.answerCbQuery();
  const page = parseInt(ctx.match[1], 10) || 0;
  await renderActiveAuctionsPage(ctx, page);
});

// ============ ЗАБЛОКИРОВАННЫЕ ============
bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true }).limit(30);
  if (!banned.length) return replyWithKeyboard(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());

  let msg = `🚫 *Заблокированные:* ${banned.length}\n\n`;
  const buttons = [];
  banned.forEach((u, i) => {
    const until = u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда';
    msg += `${i + 1}. @${u.username || 'нет'} | ${u.telegramId}\n   Причина: ${u.auctionBanReason || 'не указана'}\n   До: ${until}\n\n`;
    if (i < 15) buttons.push([Markup.button.callback(`♻️ Разблокировать #${i + 1}`, `unban_${u.telegramId}`)]);
  });
  if (banned.length > 15) msg += `… и ещё ${banned.length - 15}\n`;

  const m = await ctx.reply(msg, { parse_mode: 'Markdown', ...Markup.inlineKeyboard(buttons) });
  lastBotMsgId.set(ctx.from.id, m.message_id);
  await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
});

bot.action(/^unban_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  const uid = parseInt(ctx.match[1]);

  try {
    const u = await User.findOne({ telegramId: uid });
    if (!u || !u.isAuctionBanned) return ctx.answerCbQuery('Не заблокирован');

    await User.updateOne({ telegramId: uid }, { isAuctionBanned: false, auctionBanReason: null, auctionBanUntil: null });
    await ModerationLog.create({ adminId: ctx.from.id, targetUserId: uid, action: 'unban' });
    try { await ctx.telegram.sendMessage(uid, '✅ Ограничения сняты.'); } catch (e) {}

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

// ============ АДМИН-ИНСТРУМЕНТЫ: ВАРН / БАЛЛЫ ============
bot.hears('⚠️ Варн', async (ctx) => {
  if (!isAdmin(ctx)) return;
  ctx.session.adminWarnMode = true;
  await ctx.reply('⚠️ <b>Выдача варна</b>\n\nВведите: <code>ID причина</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } });
});

bot.hears('➕ Баллы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  ctx.session.adminPointsMode = 'add';
  await ctx.reply('➕ <b>Начисление баллов</b>\n\nВведите: <code>ID сумма [причина]</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } });
});

bot.hears('➖ Баллы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  ctx.session.adminPointsMode = 'remove';
  await ctx.reply('➖ <b>Снятие баллов</b>\n\nВведите: <code>ID сумма [причина]</code>', { parse_mode: 'HTML', reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  const isPoints = !!ctx.session?.adminPointsMode;
  const isWarn = !!ctx.session?.adminWarnMode;
  if (!isPoints && !isWarn) return next();

  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();

  if (!isAdmin(ctx)) {
    delete ctx.session.adminPointsMode;
    delete ctx.session.adminWarnMode;
    return next();
  }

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

      await ModerationLog.create({
        adminId: ctx.from.id,
        targetUserId: uid,
        action: 'edit',
        reason: (mode === 'add' ? '+' : '−') + Math.abs(amount) + ' баллов' + (reason ? `: ${reason}` : '')
      }).catch(() => {});

      try {
        const sign = mode === 'add' ? '+' : '−';
        await ctx.telegram.sendMessage(uid, `⭐ Ваши баллы изменены: ${sign}${Math.abs(amount)}${reason ? `\nПричина: ${reason}` : ''}`);
      } catch (e) {}

      await ctx.reply(`✅ Готово. Пользователь ${uid}, ${mode === 'add' ? '+' : '−'}${Math.abs(amount)} баллов.`);
      await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
      return;
    }

    if (isWarn) {
      delete ctx.session.adminWarnMode;
      const parts = text.split(/\s+/);
      const uid = parseInt(parts[0], 10);
      const reason = parts.slice(1).join(' ') || '';
      if (!uid) return ctx.reply('❌ Формат: ID причина');

      const warningsService = require('../../services/warnings.service');
      const pointsService = require('../../services/points.service');
      const r = await warningsService.addWarning(uid, ctx.from.id, reason);
      try { await pointsService.removePoints(uid, 15, 'Варн: ' + (reason || 'без причины')); } catch (e) {}

      await ModerationLog.create({
        adminId: ctx.from.id,
        targetUserId: uid,
        action: 'ban',
        reason: 'Варн: ' + (reason || 'без причины')
      }).catch(() => {});

      await ctx.reply(`✅ Варн выдан пользователю ${uid}. Активных варнов: ${r.activeCount}${r.autoBanned ? '\n🚫 Сработал автобан на месяц (5 варнов)' : ''}`);

      try {
        await ctx.telegram.sendMessage(
          uid,
          `⚠️ Вам выдан варн.\nПричина: ${reason || 'не указана'}\nСрок: 3 недели.\nСнято 15 баллов.`
        );
      } catch (e) {}

      await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
      return;
    }
  } catch (e) {
    await ctx.reply('❌ ' + e.message);
    await replyWithKeyboard(ctx, '📋 Админ-меню', keyboards.adminPanelKeyboard());
  }
});

module.exports = {};
