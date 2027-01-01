const bot = require('../bot');
const auctionService = require('../../services/auction.service');
const keyboards = require('../keyboards/main');
const User = require('../../db/models/User');
const moment = require('moment');
const config = require('../../config');
const { Markup } = require('telegraf');
const { isAdmin, renderScreen, clearAnchor, requireUsername } = require('./_utils');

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

// Профиль
bot.hears('👤 Профиль', async (ctx) => {
  const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
  await renderScreen(ctx, await buildProfileText(u), keyboards.profileKeyboard());
});

// Варны (reply-кнопка)
bot.hears('⚠️ Варны', async (ctx) => {
  const u = await User.findOne({ telegramId: ctx.from.id });
  if (!u) return renderScreen(ctx, '❌ Профиль не найден', keyboards.profileKeyboard());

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
    expired.slice(-5).forEach((w) => { text += `• ${w.reason || 'без причины'} — истёк ${moment(w.expiresAt).format('DD.MM.YYYY')}\n`; });
  }
  await renderScreen(ctx, text, keyboards.warningsKeyboard());
});

// Магазин (reply-кнопка)
bot.hears('🛒 Магазин', async (ctx) => {
  const u = await User.findOne({ telegramId: ctx.from.id });
  if (!u) return renderScreen(ctx, '❌ Профиль не найден', keyboards.profileKeyboard());
  const pinService = require('../../services/pin.service');
  const price = await pinService.getPinPrice();
  const canBuy = Math.floor((u.points || 0) / price);

  const text =
    `<b>🛒 Магазин</b>\n\n` +
    `💰 Баллы: <b>${u.points || 0}</b>\n` +
    `📌 Цена закрепа: <b>${price}</b> баллов / 1 день\n` +
    `📦 В наличии закрепов: <b>${u.pinDays || 0} дн.</b>\n` +
    `🛍 Можно купить: <b>${canBuy} дн.</b>\n\n` +
    `Нажмите «✏️ Купить дни» и введите количество.`;
  await renderScreen(ctx, text, keyboards.shopKeyboard());
});

// Ручной ввод количества дней
bot.hears('✏️ Купить дни', async (ctx) => {
  ctx.session.awaitingShopDays = true;
  await ctx.reply('✏️ Введите количество дней закрепа (целое число от 1):', { reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.awaitingShopDays) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  const n = parseInt(text, 10);
  if (!Number.isInteger(n) || n < 1) { await ctx.reply('❌ Введите целое число от 1'); return; }
  ctx.session.awaitingShopDays = false;
  try { await ctx.deleteMessage(); } catch (e) {}
  const pinService = require('../../services/pin.service');
  try {
    const r = await pinService.buyPins(ctx.from.id, n);
    const u = await User.findOne({ telegramId: ctx.from.id });
    await renderScreen(ctx,
      `✅ Куплено: <b>${r.days}</b> дн. (−${r.cost} баллов)\n\n💰 Баллы: <b>${u.points}</b>\n📌 Закрепы: <b>${u.pinDays} дн.</b>`,
      keyboards.shopKeyboard()
    );
  } catch (e) {
    await ctx.reply('❌ ' + e.message);
  }
});

// Назад из профиля/варнов/магазина → главное меню
bot.hears('◀️ Назад', async (ctx, next) => {
  if (ctx.session?.kkScreen) return next(); // КК обрабатывает свой «Назад»
  await clearAnchor(ctx);
  await renderScreen(ctx, '📋 <b>Главное меню</b>', keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.hears('🔔 Настройки уведомлений', async (ctx) => {
  const u = await User.findOne({ telegramId: ctx.from.id });
  const status = u?.notificationsEnabled ? 'включены' : 'выключены';
  await renderScreen(ctx,
    `🔔 <b>Настройки уведомлений</b>\n\nТекущий статус: ${status}\n\nНажмите кнопку внизу.`,
    Markup.keyboard([['✅ Включить', '❌ Выключить'], ['◀️ Назад']]).resize()
  );
});

bot.hears('✅ Включить', async (ctx) => {
  await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: true });
  await renderScreen(ctx, '🔔 Уведомления <b>включены</b>', Markup.keyboard([['✅ Включить', '❌ Выключить'], ['◀️ Назад']]).resize());
});

bot.hears('❌ Выключить', async (ctx) => {
  await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: false });
  await renderScreen(ctx, '🔕 Уведомления <b>выключены</b>', Markup.keyboard([['✅ Включить', '❌ Выключить'], ['◀️ Назад']]).resize());
});

bot.hears('🆘 Поддержка / Спор', async (ctx) => {
  await renderScreen(ctx, `🆘 <b>Поддержка</b>\n\nПо вопросам пишите:\nt.me/HL_auctions?direct\n\nОпишите ситуацию и приложите ID аукциона.`, keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.hears('🏆 Рейтинг', async (ctx) => {
  const top = await require('../../services/points.service').getTopSellers(10);
  let msg = '🏆 <b>Топ продавцов:</b>\n\n';
  top.forEach((u, i) => { msg += `${i+1}. @${u.username || u.telegramId} — ${u.points} баллов (${u.successfulSales || 0} продаж)\n`; });
  await renderScreen(ctx, msg, keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.hears('💰 Баланс', async (ctx) => {
  const bal = await require('../../services/points.service').getBalance(ctx.from.id);
  await renderScreen(ctx, `💰 Баланс: <b>${bal}</b> баллов`, keyboards.mainMenuKeyboard(isAdmin(ctx)));
});

bot.hears('👤 Обычное меню', async (ctx) => { if (isAdmin(ctx)) await renderScreen(ctx, 'Переключено:', keyboards.mainMenuKeyboard(true)); });

module.exports = {};
