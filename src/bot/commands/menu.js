const bot = require('../bot');
const auctionService = require('../../services/auction.service');
const keyboards = require('../keyboards/main');
const User = require('../../db/models/User');
const moment = require('moment');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, requireUsername, sendInlineKeepingKeyboard } = require('./_utils');

bot.hears('🛒 Создать аукцион', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  try { await require('../handlers/drafts').showDraftsList(ctx, ctx.from.id); } catch (e) { await ctx.reply('❌ Ошибка. Попробуйте позже.'); }
});

async function buildProfileText(u) {
  const now = new Date();
  const activeWarnings = (u.warnings || []).filter(w => new Date(w.expiresAt) > now).length;
  const banInfo = u.isAuctionBanned && u.auctionBanUntil
    ? `\n⏰ Разбан: ${moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm')}`
    : '';
  return `<b>👤 Профиль</b>\n\n` +
    `🆔 ID: <code>${u.telegramId}</code>\n` +
    `📛 Username: @${u.username || 'не указан'}\n` +
    `👋 Имя: ${u.firstName || ''} ${u.lastName || ''}\n` +
    `📅 Первый запуск: ${moment(u.createdAt).format('DD.MM.YYYY HH:mm')}\n` +
    `🚫 Статус: ${u.isAuctionBanned ? '❌ Заблокирован' : '✅ Активен'}${banInfo}\n\n` +
    `⭐ Баллы: <b>${u.points || 0}</b>\n` +
    `✅ Успешные продажи: <b>${u.successfulSales || 0}</b>\n` +
    `❌ Неуспешные продажи: <b>${u.failedSales || 0}</b>\n` +
    `🛍 Успешные покупки: <b>${u.successfulPurchases || 0}</b>\n` +
    `⚠️ Активные варны: <b>${activeWarnings}</b>\n` +
    `📌 Закрепы: <b>${u.pinDays || 0} дн.</b>`;
}

async function profileKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback('⚠️ Варны', 'profile_warnings')],
    [Markup.button.callback('🛒 Магазин', 'profile_shop')]
  ]);
}

// При входе в профиль: сообщение с текстом + inline-кнопки, и обязательно reply-клавиатура
// (mainMenuKeyboard) отдельным сообщением, чтобы она не пропала.
bot.hears('👤 Профиль', async (ctx) => {
  try {
    const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
    const text = await buildProfileText(u);
    const kb = await profileKeyboard();

    await ctx.reply(text, { parse_mode: 'HTML', ...kb });
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  } catch (e) { await replyWithKeyboard(ctx, 'Ошибка.'); }
});

bot.action('profile_warnings', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await User.findOne({ telegramId: ctx.from.id });
  if (!u) return ctx.reply('❌ Профиль не найден');

  const now = new Date();
  const active = (u.warnings || []).filter(w => new Date(w.expiresAt) > now);
  const expired = (u.warnings || []).filter(w => new Date(w.expiresAt) <= now);

  let text = `<b>⚠️ Варны</b>\n\nАктивные: ${active.length}\n\n`;
  if (active.length === 0) text += 'Активных варнов нет.';
  active.forEach((w, i) => {
    text += `${i + 1}. ${w.reason || 'без причины'}\n   Выдан: ${moment(w.createdAt).format('DD.MM.YYYY')}\n   Истекает: ${moment(w.expiresAt).format('DD.MM.YYYY')}\n\n`;
  });
  if (expired.length > 0) {
    text += `\nИстория (истёкшие): ${expired.length}\n`;
    expired.slice(-5).forEach((w) => {
      text += `• ${w.reason || 'без причины'} — истёк ${moment(w.expiresAt).format('DD.MM.YYYY')}\n`;
    });
  }

  await ctx.reply(text, {
    parse_mode: 'HTML',
    ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'profile_back')]])
  });
  await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.action('profile_back', async (ctx) => {
  await ctx.answerCbQuery();
  try { await ctx.deleteMessage(); } catch (e) {}
  const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
  const text = await buildProfileText(u);
  const kb = await profileKeyboard();
  await ctx.reply(text, { parse_mode: 'HTML', ...kb });
  await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.action('profile_shop', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await User.findOne({ telegramId: ctx.from.id });
  if (!u) return ctx.reply('❌ Профиль не найден');
  const pinService = require('../../services/pin.service');
  const price = await pinService.getPinPrice();
  const canBuy = Math.floor((u.points || 0) / price);

  const text =
    `<b>🛒 Магазин</b>\n\n` +
    `💰 Баллы: <b>${u.points || 0}</b>\n` +
    `📌 Цена закрепа: <b>${price}</b> баллов / 1 день\n` +
    `📦 В наличии закрепов: <b>${u.pinDays || 0} дн.</b>\n` +
    `🛍 Можно купить: <b>${canBuy} дн.</b>\n\n` +
    `Введите количество дней для покупки (или нажмите кнопку).`;

  const buttons = [];
  if (canBuy > 0) {
    buttons.push([Markup.button.callback(`Купить 1 дн. (${price})`, 'shop_buy_1')]);
    buttons.push([Markup.button.callback(`Купить ${canBuy} дн. (${canBuy * price})`, `shop_buy_${canBuy}`)]);
  }
  buttons.push([Markup.button.callback('✏️ Ввести количество', 'shop_buy_manual')]);
  buttons.push([Markup.button.callback('◀️ Назад', 'profile_back')]);

  await ctx.reply(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) });
  await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.action(/^shop_buy_(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const days = parseInt(ctx.match[1], 10);
  const pinService = require('../../services/pin.service');
  try {
    const r = await pinService.buyPins(ctx.from.id, days);
    await ctx.reply(
      `✅ Куплено закрепов: <b>${r.days}</b> дн.\nСписано: <b>${r.cost}</b> баллов.\n\n💰 Осталось баллов: <b>${r.points}</b>\n📌 Закрепов в наличии: <b>${r.pinDays} дн.</b>`,
      { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В магазин', 'profile_shop')]]) }
    );
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  } catch (e) {
    await ctx.reply('❌ ' + e.message);
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  }
});

bot.action('shop_buy_manual', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.session.awaitingShopDays = true;
  await ctx.reply('✏️ Введите количество дней закрепа (целое число от 1):', {
    reply_markup: { force_reply: true }
  });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.awaitingShopDays) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  const n = parseInt(text, 10);
  if (!Number.isInteger(n) || n < 1) {
    await ctx.reply('❌ Введите целое число от 1');
    return;
  }
  ctx.session.awaitingShopDays = false;
  try { await ctx.deleteMessage(); } catch (e) {}
  const pinService = require('../../services/pin.service');
  try {
    const r = await pinService.buyPins(ctx.from.id, n);
    await ctx.reply(
      `✅ Куплено закрепов: <b>${r.days}</b> дн.\nСписано: <b>${r.cost}</b> баллов.\n\n💰 Осталось баллов: <b>${r.points}</b>\n📌 Закрепов в наличии: <b>${r.pinDays} дн.</b>`,
      { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В магазин', 'profile_shop')]]) }
    );
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  } catch (e) {
    await ctx.reply('❌ ' + e.message);
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  }
});

bot.hears('🔔 Настройки уведомлений', async (ctx) => {
  try {
    const u = await User.findOne({ telegramId: ctx.from.id });
    const status = u?.notificationsEnabled ? 'включены' : 'выключены';
    const msg = await ctx.reply(`🔔 *Настройки*\n\nТекущий статус: ${status}\n\nВыберите действие:`, { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('✅ Включить', 'notify_on')], [Markup.button.callback('❌ Выключить', 'notify_off')], [Markup.button.callback('❌ Закрыть', 'close_notify')]]) });
    lastBotMsgId.set(ctx.from.id, msg.message_id);
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  } catch (e) { await replyWithKeyboard(ctx, 'Ошибка.'); }
});

bot.action('close_notify', async (ctx) => { await ctx.answerCbQuery(); await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx))); });
bot.action('notify_on', async (ctx) => { await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: true }); await ctx.answerCbQuery('Включено'); await replyWithKeyboard(ctx, '🔔 Уведомления *включены*', { parse_mode: 'Markdown' }); });
bot.action('notify_off', async (ctx) => { await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: false }); await ctx.answerCbQuery('Выключено'); await replyWithKeyboard(ctx, '🔕 Уведомления *выключены*', { parse_mode: 'Markdown' }); });
bot.action('back_to_main', async (ctx) => { await ctx.answerCbQuery(); await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx))); });

bot.hears('🆘 Поддержка / Спор', async (ctx) => {
  await replyWithKeyboard(ctx, `🆘 Поддержка\n\nПо вопросам пишите:\nt.me/HL_auctions?direct\n\nОпишите ситуацию и приложите ID аукциона.`);
});

bot.hears('🏆 Рейтинг', async (ctx) => {
  const top = await require('../../services/points.service').getTopSellers(10);
  let msg = '🏆 *Топ продавцов:*\n\n';
  top.forEach((u, i) => { msg += `${i+1}. @${u.username || u.telegramId} — ${u.points} баллов (${u.successfulSales || 0} продаж)\n`; });
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown' });
});

bot.hears('💰 Баланс', async (ctx) => {
  const bal = await require('../../services/points.service').getBalance(ctx.from.id);
  await replyWithKeyboard(ctx, `💰 Баланс: *${bal}* баллов`, { parse_mode: 'Markdown' });
});

bot.hears('👤 Обычное меню', async (ctx) => { if (isAdmin(ctx)) await replyWithKeyboard(ctx, 'Переключено:', keyboards.mainMenuKeyboard(true)); });

module.exports = {};
