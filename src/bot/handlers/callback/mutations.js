// src/bot/handlers/callback/mutations.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const stateManager = require('../../../fsm/state.manager');
const auctionKeyboards = require('../../keyboards/auction');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const { Markup } = require('telegraf');
const { formatHorseTemplate } = require('../../../utils/helpers');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

async function showMutationSlotMenu(ctx) {
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  const cur = draft.data.mutations || 'нет';

  let arr = cur !== 'нет' ? cur.split(', ').filter(m => m.trim()) : [];
  const hasWings = draft.data.wings && draft.data.wings !== 'нет';
  const totalSlots = parseInt(draft.data.mutationSlots?.split('/')[0] || '0');
  const usedSlots = arr.length + (hasWings ? 1 : 0);

  let msg = 'Выберите номер мутации:\n\n';
  msg += `Текущие мутации: ${cur}\n`;
  if (hasWings) msg += `Крылья: ${draft.data.wings} (занимают 1 слот)\n`;
  msg += `Занято слотов: ${usedSlots}/${totalSlots}\n\n`;

  const btns = [
    [Markup.button.callback(`1 Мутация 1 ${arr[0] ? '✓' : ''}`, 'mutation_slot_1')],
    [Markup.button.callback(`2 Мутация 2 ${arr[1] ? '✓' : ''}`, 'mutation_slot_2')],
    [Markup.button.callback(`3 Мутация 3 ${arr[2] ? '✓' : ''}`, 'mutation_slot_3')],
    [Markup.button.callback(`4 Мутация 4 ${arr[3] ? '✓' : ''}`, 'mutation_slot_4')],
    [Markup.button.callback('🗑 Сбросить все', 'mutation_reset_all')],
    [Markup.button.callback('◀️ Назад', 'cancel_edit')]
  ];
  const m = await ctx.reply(msg, Markup.inlineKeyboard(btns));
  stateManager.addTempMessage(ctx, m.message_id);
}

function getAvailableSlots(draft) {
  const mutationSlotsStr = draft.data.mutationSlots || '0/4';
  const selectedSlots = parseInt(mutationSlotsStr.split('/')[0] || '0');
  const hasWings = draft.data.wings && draft.data.wings !== 'нет';
  return selectedSlots - (hasWings ? 1 : 0);
}

function buildSlotHandler(slotNumber) {
  return async (ctx) => {
    await ctx.answerCbQuery();
    const s = stateManager.getState(ctx);
    const draft = await AuctionDraft.findById(s.draftId);
    const available = getAvailableSlots(draft);

    if (available < slotNumber) {
      const reason = `❌ Недостаточно слотов! Доступно для мутаций: ${available}`;
      await ctx.answerCbQuery(reason, { show_alert: true, cache_time: 10 });
      const msg = await ctx.reply(reason);
      setTimeout(async () => { try { await ctx.telegram.deleteMessage(ctx.chat.id, msg.message_id); } catch (e) {} }, 3000);
      return;
    }

    stateManager.updateState(ctx, { awaitingInput: { field: 'mutations', mutationSlot: slotNumber, multi: true } });
    await safeDeleteCurrentMessage(ctx);
    await showMutationSearchMenu(ctx);
  };
}

bot.action('mutation_slot_1', buildSlotHandler(1));
bot.action('mutation_slot_2', buildSlotHandler(2));
bot.action('mutation_slot_3', buildSlotHandler(3));
bot.action('mutation_slot_4', buildSlotHandler(4));

bot.action('mutation_reset_all', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  await auctionService.updateDraft(state.draftId, { mutations: 'нет' });
  const draft = await AuctionDraft.findById(state.draftId);
  const user = await User.findOne({ telegramId: ctx.from.id });
  const sellerInfo = user ? { username: user.username, telegramId: user.telegramId } : null;
  const template = formatHorseTemplate(draft.data, sellerInfo, false);
  const keyboard = auctionKeyboards.horseEditKeyboard();
  try { await ctx.telegram.editMessageText(ctx.chat.id, state.templateMessageId, null, template, { parse_mode: 'HTML', reply_markup: keyboard.reply_markup }); } catch (e) {}
  await safeDeleteCurrentMessage(ctx);
  stateManager.clearAwaitingInput(ctx);
});

async function showMutationSearchMenu(ctx) {
  const state = stateManager.getState(ctx); const slot = state.awaitingInput?.mutationSlot || 1;
  const msg = await ctx.reply(`Выберите способ поиска для мутации ${slot}:`, Markup.inlineKeyboard([
    [Markup.button.callback('🔤 По алфавиту', 'show_alphabet_mutation')],
    [Markup.button.callback('📋 Весь список', 'show_full_mutations')],
    [Markup.button.callback('◀️ Назад', 'mutation_select_back')]
  ]));
  stateManager.addTempMessage(ctx, msg.message_id);
}

bot.action('mutation_select_back', async (ctx) => { await ctx.answerCbQuery(); await safeDeleteCurrentMessage(ctx); await showMutationSlotMenu(ctx); });
bot.action('edit_mutations', async (ctx) => { await ctx.answerCbQuery(); await showMutationSlotMenu(ctx); });
bot.action('show_full_mutations', async (ctx) => { await ctx.answerCbQuery(); try { await ctx.editMessageText('Выберите мутацию:', auctionKeyboards.listKeyboard(constants.MUTATIONS, 'mutation_select', 'mutation_select_back', 0)); } catch (e) { const msg = await ctx.reply('Выберите мутацию:', auctionKeyboards.listKeyboard(constants.MUTATIONS, 'mutation_select', 'mutation_select_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); } });

const constants = require('../../../utils/constants');

module.exports = { showMutationSlotMenu, showMutationSearchMenu, getAvailableSlots };
