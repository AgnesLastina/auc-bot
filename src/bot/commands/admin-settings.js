const bot = require('../bot');
const settingsService = require('../../services/settings.service');
const keyboards = require('../keyboards/main');
const { lastBotMsgId, isAdmin, replyWithKeyboard, getAdminPanelText } = require('./_utils');

async function getSettingsText() {
  const s = await settingsService.get();
  const mode = s.publishMode === 'auto' ? '🚀 *АВТО-публикация*' : '👮 *РУЧНАЯ публикация*';
  const verify = s.autoVerify ? '✅ *Проверка фото ВКЛ*' : '❌ *Проверка фото ВЫКЛ*';
  return `⚙️ *Настройки бота*\n\n${mode}\n${verify}\n\nНажмите на кнопку:`;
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

bot.action('settings_back', async (ctx) => {
  await ctx.answerCbQuery(); await ctx.deleteMessage();
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

module.exports = {};
