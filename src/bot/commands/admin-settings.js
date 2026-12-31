const bot = require('../bot');
const settingsService = require('../../services/settings.service');
const keyboards = require('../keyboards/main');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, getAdminPanelText } = require('./_utils');

async function getSettingsText() {
  const s = await settingsService.get();
  const mode = s.publishMode === 'auto' ? '🚀 *АВТО-публикация*' : '👮 *РУЧНАЯ публикация*';
  const verify = s.autoVerify ? '✅ *Проверка фото ВКЛ*' : '❌ *Проверка фото ВЫКЛ*';
  const chat = s.cancelledBidsChatId ? `💬 *Чат отменённых ставок:* \`${s.cancelledBidsChatId}\`` : '💬 *Чат отменённых ставок:* не задан';
  return `⚙️ *Настройки бота*\n\n${mode}\n${verify}\n${chat}\n\nНажмите на кнопку:`;
}

bot.hears('⚙️ Настройки бота', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const s = await settingsService.get();
  const msg = await ctx.reply(await getSettingsText(), { parse_mode: 'Markdown', ...keyboards.botSettingsKeyboard(s) });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
});

bot.action('settings_toggle_publish', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  const s = await settingsService.get();
  await settingsService.setPublishMode(s.publishMode === 'auto' ? 'manual' : 'auto', ctx.from.id);
  const u = await settingsService.get();
  await ctx.editMessageText(await getSettingsText(), { parse_mode: 'Markdown', ...keyboards.botSettingsKeyboard(u) }).catch(()=>{});
  await ctx.answerCbQuery('Режим изменён');
});

bot.action('settings_toggle_verify', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  const s = await settingsService.get();
  await settingsService.setAutoVerify(!s.autoVerify, ctx.from.id);
  const u = await settingsService.get();
  await ctx.editMessageText(await getSettingsText(), { parse_mode: 'Markdown', ...keyboards.botSettingsKeyboard(u) }).catch(()=>{});
  await ctx.answerCbQuery('Проверка изменена');
});

// ✅ Ввод ID чата для отменённых ставок
bot.action('settings_set_cancel_chat', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Доступ запрещён');
  await ctx.answerCbQuery();
  ctx.session.awaitingCancelChatId = true;
  const msg = await ctx.reply(
    '💬 *Чат отменённых ставок*\n\nОтправьте ID чата (например `-1001234567890`) или ссылку `https://t.me/c/...`.\n\nОтправьте «сброс», чтобы очистить.',
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([[Markup.button.callback('❌ Отмена', 'settings_cancel_chat_cancel')]])
    }
  );
  lastBotMsgId.set(ctx.from.id, msg.message_id);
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
  // Поддержка ссылки вида https://t.me/c/1234567890/123
  const m = text.match(/t\.me\/c\/(\d+)/);
  if (m) chatId = '-100' + m[1];

  if (!/^-?\d+$/.test(chatId)) {
    await ctx.reply('❌ Некорректный ID чата. Пример: `-1001234567890`', { parse_mode: 'Markdown' });
    return;
  }

  await settingsService.setCancelledBidsChat(chatId, ctx.from.id);
  await ctx.reply(`✅ Чат отменённых ставок установлен: \`${chatId}\``, { parse_mode: 'Markdown' });
});

bot.action('settings_back', async (ctx) => {
  await ctx.answerCbQuery(); await ctx.deleteMessage();
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

module.exports = {};
