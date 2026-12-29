// src/bot/handlers/callback/pagination.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const auctionKeyboards = require('../../keyboards/auction');
const { Markup } = require('telegraf');
const { deleteMessages } = require('../../../utils/telegram-helpers');
const { PAGE_CONFIGS, ALPHABET_CONFIGS } = require('./constants');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

bot.action(/^(.+)_page_(\d+)$/, async (ctx) => {
  const prefix = ctx.match[1]; const page = parseInt(ctx.match[2]);
  await ctx.answerCbQuery();
  const cfg = PAGE_CONFIGS[prefix];
  if (!cfg) return;
  try { await ctx.editMessageText(cfg.title, auctionKeyboards.listKeyboard(cfg.items, prefix, cfg.backAction, page)); }
  catch (e) { const msg = await ctx.reply(cfg.title, auctionKeyboards.listKeyboard(cfg.items, prefix, cfg.backAction, page)); stateManager.addTempMessage(ctx, msg.message_id); }
});

bot.action(/^show_alphabet_(.+)$/, async (ctx) => {
  const type = ctx.match[1]; const cfg = ALPHABET_CONFIGS[type]; await ctx.answerCbQuery();
  try { await ctx.editMessageText(`Выберите первую букву (${cfg.title}):`, auctionKeyboards.alphabetKeyboard(cfg.items, type, `${type}_alphabet_back`)); }
  catch (e) { const msg = await ctx.reply(`Выберите первую букву (${cfg.title}):`, auctionKeyboards.alphabetKeyboard(cfg.items, type, `${type}_alphabet_back`)); stateManager.addTempMessage(ctx, msg.message_id); }
});

bot.action(/^(.+)_letter_(.+)$/, async (ctx) => {
  const type = ctx.match[1]; const letter = ctx.match[2]; const cfg = ALPHABET_CONFIGS[type];
  if (!cfg) return ctx.answerCbQuery('Error'); await ctx.answerCbQuery();
  const sp = `${type}_select`;
  try { await ctx.editMessageText(`${cfg.title} на букву "${letter}":`, auctionKeyboards.filteredListKeyboard(cfg.items, sp, letter, `${type}_filtered_back`, 0)); }
  catch (e) { const msg = await ctx.reply(`${cfg.title} на букву "${letter}":`, auctionKeyboards.filteredListKeyboard(cfg.items, sp, letter, `${type}_filtered_back`, 0)); stateManager.addTempMessage(ctx, msg.message_id); }
});

bot.action(/^(.+)_filtered_(.+)_page_(\d+)$/, async (ctx) => {
  const type = ctx.match[1]; const letter = ctx.match[2]; const page = parseInt(ctx.match[3]); const cfg = ALPHABET_CONFIGS[type];
  if (!cfg) return ctx.answerCbQuery('Error'); await ctx.answerCbQuery();
  const sp = `${type}_select`;
  try { await ctx.editMessageText(`${cfg.title} на букву "${letter}":`, auctionKeyboards.filteredListKeyboard(cfg.items, sp, letter, `${type}_filtered_back`, page)); }
  catch (e) { const msg = await ctx.reply(`${cfg.title} на букву "${letter}":`, auctionKeyboards.filteredListKeyboard(cfg.items, sp, letter, `${type}_filtered_back`, page)); stateManager.addTempMessage(ctx, msg.message_id); }
});

['species', 'wings', 'mutation', 'accessory', 'potion'].forEach(type => {
  bot.action(`${type}_filtered_back`, async (ctx) => { await ctx.answerCbQuery(); const cfg = ALPHABET_CONFIGS[type];
    try { await ctx.editMessageText(`Выберите первую букву (${cfg.title}):`, auctionKeyboards.alphabetKeyboard(cfg.items, type, `${type}_alphabet_back`)); }
    catch (e) { const msg = await ctx.reply(`Выберите первую букву (${cfg.title}):`, auctionKeyboards.alphabetKeyboard(cfg.items, type, `${type}_alphabet_back`)); stateManager.addTempMessage(ctx, msg.message_id); } });

  bot.action(`${type}_alphabet_back`, async (ctx) => { await ctx.answerCbQuery();
    try { await ctx.editMessageText('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', `show_alphabet_${type}`)], [Markup.button.callback('📋 Весь список', `show_full_${type}`)], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); }
    catch (e) { const msg = await ctx.reply('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', `show_alphabet_${type}`)], [Markup.button.callback('📋 Весь список', `show_full_${type}`)], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); } });
});

['species_select_back', 'wings_select_back', 'accessory_name_back', 'potion_name_back'].forEach(action => {
  const type = action.replace('_select_back', '').replace('_name_back', '');
  bot.action(action, async (ctx) => { await ctx.answerCbQuery();
    try { await ctx.editMessageText('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', `show_alphabet_${type}`)], [Markup.button.callback('📋 Весь список', `show_full_${type}`)], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); }
    catch (e) { const msg = await ctx.reply('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', `show_alphabet_${type}`)], [Markup.button.callback('📋 Весь список', `show_full_${type}`)], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); } });
});

bot.action('cancel_edit', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.clearAwaitingInput(ctx);
  const state = stateManager.getState(ctx);
  const tms = stateManager.getTempMessages(ctx);
  await deleteMessages(ctx, tms);
  stateManager.clearTempMessages(ctx);
  await safeDeleteCurrentMessage(ctx);
});

bot.action('edit_back', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.clearAwaitingInput(ctx);
  const state = stateManager.getState(ctx);
  const tms = stateManager.getTempMessages(ctx);
  await deleteMessages(ctx, tms);
  stateManager.clearTempMessages(ctx);
  await safeDeleteCurrentMessage(ctx);
});
