const bot = require('../bot');
const auctionService = require('../../services/auction.service');
const keyboards = require('../keyboards/main');
const User = require('../../db/models/User');
const moment = require('moment');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, requireUsername } = require('./_utils');

bot.hears('🛒 Создать аукцион', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  try { await require('../handlers/drafts').showDraftsList(ctx, ctx.from.id); } catch (e) { await ctx.reply('❌ Ошибка. Попробуйте позже.'); }
});

bot.hears('👤 Профиль', async (ctx) => {
  try {
    const u = await auctionService.findOrCreateUser(ctx.from.id, ctx.from);
    const banInfo = u.isAuctionBanned && u.auctionBanUntil ? `\n⏰ Разбан: ${moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm')}` : '';
    const msg = `<b>👤 Профиль</b>\n\n🆔 ID: <code>${u.telegramId}</code>\n📛 Username: @${u.username || 'не указан'}\n👋 Имя: ${u.firstName || ''} ${u.lastName || ''}\n📅 Регистрация: ${moment(u.createdAt).format('DD.MM.YYYY')}\n🚫 Статус: ${u.isAuctionBanned ? '❌ Заблокирован' : '✅ Активен'}${banInfo}`;
    await replyWithKeyboard(ctx, msg, { parse_mode: 'HTML' });
  } catch (e) { await replyWithKeyboard(ctx, 'Ошибка.'); }
});

bot.hears('🔔 Настройки уведомлений', async (ctx) => {
  try {
    const u = await User.findOne({ telegramId: ctx.from.id });
    const status = u?.notificationsEnabled ? 'включены' : 'выключены';
    const prev = lastBotMsgId.get(ctx.from.id); if (prev) try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch(e){}
    const msg = await ctx.reply(`🔔 *Настройки*\n\nТекущий статус: ${status}\n\nВыберите действие:`, { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('✅ Включить', 'notify_on')], [Markup.button.callback('❌ Выключить', 'notify_off')], [Markup.button.callback('❌ Закрыть', 'close_notify')]]) });
    lastBotMsgId.set(ctx.from.id, msg.message_id);
  } catch (e) { await replyWithKeyboard(ctx, 'Ошибка.'); }
});

bot.action('close_notify', async (ctx) => { await ctx.answerCbQuery(); await ctx.deleteMessage(); await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx))); });
bot.action('notify_on', async (ctx) => { await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: true }); await ctx.answerCbQuery('Включено'); await ctx.deleteMessage(); await replyWithKeyboard(ctx, '🔔 Уведомления *включены*', { parse_mode: 'Markdown' }); });
bot.action('notify_off', async (ctx) => { await User.updateOne({ telegramId: ctx.from.id }, { notificationsEnabled: false }); await ctx.answerCbQuery('Выключено'); await ctx.deleteMessage(); await replyWithKeyboard(ctx, '🔕 Уведомления *выключены*', { parse_mode: 'Markdown' }); });
bot.action('back_to_main', async (ctx) => { await ctx.answerCbQuery(); await ctx.deleteMessage(); await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx))); });

bot.hears('🆘 Поддержка / Спор', async (ctx) => {
  await replyWithKeyboard(ctx, `🆘 Поддержка\n\nПо вопросам пишите:\nt.me/HL_auctions?direct\n\nОпишите ситуацию и приложите ID аукциона.`);
});

bot.hears('🏆 Рейтинг', async (ctx) => {
  const top = await require('../../services/points.service').getTopSellers(10);
  let msg = '🏆 *Топ продавцов:*\n\n';
  top.forEach((u, i) => { msg += `${i+1}. @${u.username || u.telegramId} — ${u.points} баллов (${u.totalSales} продаж)\n`; });
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown' });
});

bot.hears('💰 Баланс', async (ctx) => {
  const bal = await require('../../services/points.service').getBalance(ctx.from.id);
  await replyWithKeyboard(ctx, `💰 Баланс: *${bal}* баллов`, { parse_mode: 'Markdown' });
});

bot.hears('👤 Обычное меню', async (ctx) => { if (isAdmin(ctx)) await replyWithKeyboard(ctx, 'Переключено:', keyboards.mainMenuKeyboard(true)); });

module.exports = {};
