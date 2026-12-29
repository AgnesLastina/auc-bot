// src/bot/handlers/callback/accessory-edit.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const auctionKeyboards = require('../../keyboards/auction');
const constants = require('../../../utils/constants');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { Markup } = require('telegraf');

bot.action('edit_name', async (ctx) => {
  await ctx.answerCbQuery();
  const s = stateManager.getState(ctx);
  const d = await AuctionDraft.findById(s.draftId);
  const t = d.category === 'accessory' ? 'accessory' : 'potion';
  stateManager.setAwaitingInput(ctx, 'name');
  const msg = await ctx.reply('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', `show_alphabet_${t}`)], [Markup.button.callback('📋 Весь список', `show_full_${t}`)], [Markup.button.callback('◀️ Назад', 'cancel_edit')]]));
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('show_full_accessory', async (ctx) => { await ctx.answerCbQuery(); try { await ctx.editMessageText('Выберите аксессуар:', auctionKeyboards.listKeyboard(constants.ACCESSORY_ALL, 'accessory_name_select', 'accessory_name_back', 0)); } catch (e) { const msg = await ctx.reply('Выберите аксессуар:', auctionKeyboards.listKeyboard(constants.ACCESSORY_ALL, 'accessory_name_select', 'accessory_name_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); } });
bot.action('show_full_potion', async (ctx) => { await ctx.answerCbQuery(); try { await ctx.editMessageText('Выберите зелье:', auctionKeyboards.listKeyboard(constants.POTION_ALL, 'potion_select', 'potion_name_back', 0)); } catch (e) { const msg = await ctx.reply('Выберите зелье:', auctionKeyboards.listKeyboard(constants.POTION_ALL, 'potion_select', 'potion_name_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); } });
bot.action('edit_type', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'accessoryType'); const msg = await ctx.reply('Выберите тип:', auctionKeyboards.listKeyboard(constants.ACCESSORY_TYPES, 'accessory_type_select', 'edit_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_theme', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'theme'); const msg = await ctx.reply('Выберите тему:', auctionKeyboards.listKeyboard(constants.ACCESSORY_THEMES, 'accessory_theme_select', 'edit_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_quantity', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'quantity', { validator: 'quantity' }); const msg = await ctx.reply('Введите количество (1-999):', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });
