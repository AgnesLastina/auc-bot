const bot = require('../bot');
const settingsService = require('../../services/settings.service');
const keyboards = require('../keyboards/main');
const { Markup } = require('telegraf');
const { isAdmin, replaceInterface } = require('./_utils');

async function getSettingsText() {
  const s = await settingsService.get();
  const mode = s.publishMode === 'auto' ? '🚀 <b>АВТО-публикация</b>' : '👮 <b>РУЧНАЯ публикация</b>';
  const verify = s.autoVerify ? '✅ <b>Проверка фото ВКЛ</b>' : '❌ <b>Проверка фото ВЫКЛ</b>';
  const chat = s.cancelledBidsChatId ? `💬 <b>Чат отменённых ставок:</b> <code>${s.cancelledBidsChatId}</code>` : '💬 <b>Чат отменённых ставок:</b> не задан';
  return `⚙️ <b>Настройки бота</b>\n\n${mode}\n${verify}\n${chat}\n\nНажмите на кнопку:`;
}

// Меню настроек — показывается через inline-кнопку «⚙️ Настройки бота» в админ-панели (callback admin_settings) —
// но на всякий случай поддержим и старый hear.
bot.hears('⚙️ Настройки бота', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const s = await settingsService.get();
  await replaceInterface(ctx, await getSettingsText(), { ...keyboards.botSettingsKeyboard(s) });
});

bot.action('settings_toggle_publish', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  await ctx.answerCbQuery();
  const s = await settingsService.get();
  await settingsService.setPublishMode(s.publishMode === 'auto' ? 'manual' : 'auto', ctx.from.id);
  const u = await settingsService.get();
  await replaceInterface(ctx, await getSettingsText(), { ...keyboards.botSettingsKeyboard(u) });
});

bot.action('settings_toggle_verify', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  await ctx.answerCbQuery();
  const s = await settingsService.get();
  await settingsService.setAutoVerify(!s.autoVerify, ctx.from.id);
  const u = await settingsService.get();
  await replaceInterface(ctx, await getSettingsText(), { ...keyboards.botSettingsKeyboard(u) });
});

bot.action('settings_set_cancel_chat', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  await ctx.answerCbQuery();
  ctx.session.awaitingCancelChatId = true;
  await ctx.reply('💬 <b>Чат отменённых ставок</b>\n\nОтправьте ID чата (например <code>-1001234567890</code>) или ссылку <code>https://t.me/c/...</code>.\n\nОтправьте «сброс», чтобы очистить.', {
    parse_mode: 'HTML',
    ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отмена', 'settings_cancel_chat_cancel')]])
  });
});

bot.action('settings_cancel_chat_cancel', async (ctx) => {
  await ctx.answerCbQuery();
  delete ctx.session.awaitingCancelChatId;
  try { await ctx.deleteMessage(); } catch (e) {}
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.awaitingCancelChatId) return next();
  if (!isAdmin(ctx)) { delete ctx.session.awaitingCancelChatId; return next(); }
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  delete ctx.session.awaitingCancelChatId;
  try { await ctx.deleteMessage(); } catch (e) {}

  if (text.toLowerCase() === 'сброс' || text.toLowerCase() === 'reset') {
    await settingsService.setCancelledBidsChat(null, ctx.from.id);
    await ctx.reply('✅ Чат отменённых ставок очищен.');
    return;
  }

  let chatId = text;
  const m = text.match(/t\.me\/c\/(\d+)/);
  if (m) chatId = '-100' + m[1];
  if (!/^-?\d+$/.test(chatId)) {
    await ctx.reply('❌ Некорректный ID чата. Пример: <code>-1001234567890</code>', { parse_mode: 'HTML' });
    return;
  }
  await settingsService.setCancelledBidsChat(chatId, ctx.from.id);
  await ctx.reply(`✅ Чат отменённых ставок установлен: <code>${chatId}</code>`, { parse_mode: 'HTML' });
});

bot.action('settings_back', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔');
  await ctx.answerCbQuery();
  const { getAdminPanelText } = require('./_utils');
  await replaceInterface(ctx, await getAdminPanelText(ctx.from.username), { ...keyboards.adminPanelInlineKeyboard() });
});

module.exports = {};
