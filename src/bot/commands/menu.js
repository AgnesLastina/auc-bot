const bot = require('../bot');
const auctionService = require('../../services/auction.service');
const keyboards = require('../keyboards/main');
const User = require('../../db/models/User');
const moment = require('moment');
const config = require('../../config');
const { Markup } = require('telegraf');
const { isAdmin, escapeHtml, replaceInterface, sendScreen, requireUsername } = require('./_utils');

async function buildProfileText(u) {
  const now = new Date();
  const activeWarnings = (u.warnings || []).filter(w => new Date(w.expiresAt) > now).length;
  const banInfo = u.isAuctionBanned && u.auctionBanUntil
    ? `\n⏰ Разбан: ${moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm')}`
    : '';
  return (
    `👤 <b>Профиль</b>\n\n` +
    `🆔 ID: <code>${u.telegramId}</code>\n` +
    `📛 Username: @${escapeHtml(u.username || 'не указан')}\n` +
    `👋 Имя: ${escapeHtml((u.firstName || '') + ' ' + (u.lastName || ''))}\n` +
    `📅 Первый запуск: ${moment(u.createdAt).format('DD.MM.YYYY HH:mm')}\n` +
    `🚫 Статус: ${u.isAuctionBanned ? '❌ Заблокирован' : '✅ Активен'}${banInfo}\n\n` +
    `⭐ Баллы: <b>${u.points || 0}</b>\n` +
    `✅ Успешные продажи: <b>${u.successfulSales || 0}</b>\n` +
    `❌ Неуспешные продажи: <b>${u.failedSales || 0}</b>\n` +
    `🛍 Успешные покупки: <b>${u.successfulPurchases || 0}</b>\n` +
    `⚠️ Активные варны: <b>${activeWarnings}</b>\n` +
    `📌 Закрепы: <b>${u.pinDays || 0} дн.</b>`
  );
}

async function renderMainMenu(ctx, u) {
  const text =
    `༅༄࿓ <b>Добро пожаловать в LUNALO!</b>\n` +
    `Используйте команду /start, если кнопки исчезнут!\n\n` +
    await buildProfileText(u) +
    `\n\n` +
    (isAdmin(ctx) ? `👑 Вы администратор — доступна «Админ-панель».` : '');
  await replaceInterface(ctx, text, { ...keyboards.mainInlineKeyboard(isAdmin(ctx)) });
}

async function renderProfile(ctx) {
  const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
  const text = await buildProfileText(u);
  await replaceInterface(ctx, text, { ...keyboards.profileInlineKeyboard() });
}

bot.action('nav_main', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
  await renderMainMenu(ctx, u);
});

bot.action('back_to_main', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
  await renderMainMenu(ctx, u);
});

bot.action('nav_profile', async (ctx) => { await ctx.answerCbQuery(); await renderProfile(ctx); });

bot.action('nav_create_auction', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;
  try { await require('../handlers/drafts').showDraftsList(ctx, ctx.from.id, true); } catch (e) { await ctx.reply('❌ Ошибка. Попробуйте позже.'); }
});

bot.action('nav_my_auctions', async (ctx) => { await ctx.answerCbQuery(); await require('./my-auctions').showMyAuctions(ctx); });
bot.action('nav_participations', async (ctx) => { await ctx.answerCbQuery(); await require('./my-auctions').showParticipations(ctx); });
bot.action('nav_kk', async (ctx) => { await ctx.answerCbQuery(); await require('./kk-orders').showKkMain(ctx); });

bot.action('nav_admin', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  const { getAdminPanelText } = require('./_utils');
  await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), { ...keyboards.adminPanelInlineKeyboard() });
});

bot.action('nav_notify', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await User.findOne({ telegramId: ctx.from.id });
  const enabled = !!u?.notificationsEnabled;
  await replaceInterface(ctx, `🔔 <b>Настройки уведомлений</b>\n\nТекущий статус: <b>${enabled ? 'включены' : 'выключены'}</b>`, { ...keyboards.notifyInlineKeyboard(enabled) });
});

bot.action('notify_on', async (ctx) => {
  await ctx.answerCbQuery();
  await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: true });
  await replaceInterface(ctx, `🔔 Уведомления <b>включены</b>`, { ...keyboards.notifyInlineKeyboard(true) });
});

bot.action('notify_off', async (ctx) => {
  await ctx.answerCbQuery();
  await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: false });
  await replaceInterface(ctx, `🔕 Уведомления <b>выключены</b>`, { ...keyboards.notifyInlineKeyboard(false) });
});

bot.action('nav_support', async (ctx) => {
  await ctx.answerCbQuery();
  await replaceInterface(ctx, `🆘 <b>Поддержка</b>\n\nПо вопросам пишите: t.me/HL_auctions?direct\n\nОпишите ситуацию и приложите ID аукциона.`, { ...Markup.inlineKeyboard([[Markup.button.callback('◀️ В главное меню', 'nav_main')]]) });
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
    text += `${i + 1}. ${escapeHtml(w.reason || 'без причины')}\n   Выдан: ${moment(w.createdAt).format('DD.MM.YYYY')}\n   Истекает: ${moment(w.expiresAt).format('DD.MM.YYYY')}\n\n`;
  });
  if (expired.length > 0) {
    text += `\nИстория (истёкшие): ${expired.length}\n`;
    expired.slice(-5).forEach((w) => { text += `• ${escapeHtml(w.reason || 'без причины')} — истёк ${moment(w.expiresAt).format('DD.MM.YYYY')}\n`; });
  }
  await replaceInterface(ctx, text, {
    ...Markup.inlineKeyboard([
      [Markup.button.callback('🛒 Магазин', 'profile_shop')],
      [Markup.button.callback('◀️ В главное меню', 'nav_main')]
    ])
  });
});

bot.action('profile_shop', async (ctx) => {
  await ctx.answerCbQuery();
  const u = await User.findOne({ telegramId: ctx.from.id });
  if (!u) return ctx.reply('❌ Профиль не найден');
  const pinService = require('../../services/pin.service');
  const price = await pinService.getPinPrice();
  const canBuy = Math.floor((u.points || 0) / price);
  const text = `<b>🛒 Магазин</b>\n\n💰 Баллы: <b>${u.points || 0}</b>\n📌 Цена закрепа: <b>${price}</b> баллов / 1 день\n📦 В наличии закрепов: <b>${u.pinDays || 0} дн.</b>\n🛍 Можно купить: <b>${canBuy} дн.</b>\n\nВведите количество дней для покупки.`;
  const buttons = [];
  if (canBuy > 0) {
    buttons.push([Markup.button.callback(`Купить 1 дн. (${price})`, 'shop_buy_1')]);
    buttons.push([Markup.button.callback(`Купить ${canBuy} дн. (${canBuy * price})`, `shop_buy_${canBuy}`)]);
  }
  buttons.push([Markup.button.callback('✏️ Ввести количество', 'shop_buy_manual')]);
  // ✅ Назад из магазина сразу в главное меню
  buttons.push([Markup.button.callback('◀️ В главное меню', 'nav_main')]);
  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
});

bot.action(/^shop_buy_(\d+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  const days = parseInt(ctx.match[1], 10);
  const pinService = require('../../services/pin.service');
  try {
    const r = await pinService.buyPins(ctx.from.id, days);
    await replaceInterface(ctx, `✅ Куплено закрепов: <b>${r.days}</b> дн.\nСписано: <b>${r.cost}</b> баллов.\n\n💰 Осталось баллов: <b>${r.points}</b>\n📌 Закрепов в наличии: <b>${r.pinDays} дн.</b>`, {
      ...Markup.inlineKeyboard([
        [Markup.button.callback('◀️ В магазин', 'profile_shop')],
        [Markup.button.callback('🏠 В главное меню', 'nav_main')]
      ])
    });
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

bot.action('shop_buy_manual', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.session.awaitingShopDays = true;
  const msg = await ctx.reply('✏️ Введите количество дней закрепа (целое число от 1):', { reply_markup: { force_reply: true } });
  ctx.session.shopDaysMsgId = msg.message_id;
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.awaitingShopDays) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  const n = parseInt(text, 10);
  if (!Number.isInteger(n) || n < 1) { await ctx.reply('❌ Введите целое число от 1'); return; }
  ctx.session.awaitingShopDays = false;

  // ✅ Удаляем «Введите количество…» и сообщение пользователя
  try { await ctx.deleteMessage(); } catch (e) {}
  if (ctx.session.shopDaysMsgId) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.shopDaysMsgId); } catch (e) {}
    delete ctx.session.shopDaysMsgId;
  }

  const pinService = require('../../services/pin.service');
  try {
    const r = await pinService.buyPins(ctx.from.id, n);
    await replaceInterface(ctx, `✅ Куплено закрепов: <b>${r.days}</b> дн.\nСписано: <b>${r.cost}</b> баллов.\n\n💰 Осталось баллов: <b>${r.points}</b>\n📌 Закрепов в наличии: <b>${r.pinDays} дн.</b>`, {
      ...Markup.inlineKeyboard([
        [Markup.button.callback('◀️ В магазин', 'profile_shop')],
        [Markup.button.callback('🏠 В главное меню', 'nav_main')]
      ])
    });
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = { renderMainMenu, renderProfile };
