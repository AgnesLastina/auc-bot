// src/bot/handlers/callback/horse-edit.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const auctionKeyboards = require('../../keyboards/auction');
const keyboards = require('../../keyboards/main');
const constants = require('../../../utils/constants');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { updateDraftField } = require('../draft.handler');
const { deleteAndAnswer } = require('../../../utils/telegram-helpers');
const { Markup } = require('telegraf');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

bot.action('edit_species', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'species'); const msg = await ctx.reply('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', 'show_alphabet_species')], [Markup.button.callback('📋 Весь список', 'show_full_species')], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('show_full_species', async (ctx) => { await ctx.answerCbQuery(); try { await ctx.editMessageText('Выберите вид:', auctionKeyboards.listKeyboard(constants.HORSE_SPECIES, 'species_select', 'species_select_back', 0)); } catch (e) { const msg = await ctx.reply('Выберите вид:', auctionKeyboards.listKeyboard(constants.HORSE_SPECIES, 'species_select', 'species_select_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); } });
bot.action('edit_fertility', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'fertility'); const msg = await ctx.reply('Может ли спариваться?', keyboards.yesNoKeyboard('fertility')); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action(/^fertility_(yes|no)$/, async (ctx) => { const v = ctx.match[1] === 'yes' ? 'да' : 'нет'; const s = stateManager.getState(ctx); deleteAndAnswer(ctx).catch(() => {}); await updateDraftField(ctx, s.draftId, { fertility: v }); });
bot.action('edit_gender', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'gender'); const msg = await ctx.reply('Укажите пол:', keyboards.genderKeyboard()); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action(/^gender_(male|female)$/, async (ctx) => { const v = ctx.match[1] === 'male' ? 'мужской' : 'женский'; const s = stateManager.getState(ctx); deleteAndAnswer(ctx).catch(() => {}); await updateDraftField(ctx, s.draftId, { gender: v }); });
bot.action('edit_size', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'size'); const msg = await ctx.reply('Выберите рост:', auctionKeyboards.listKeyboard(constants.HORSE_SIZES, 'size_select', 'edit_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_wings', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'wings', { defaultValue: 'нет' }); const msg = await ctx.reply('Выберите способ поиска:', Markup.inlineKeyboard([[Markup.button.callback('🔤 По алфавиту', 'show_alphabet_wings')], [Markup.button.callback('📋 Весь список', 'show_full_wings')], [Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('show_full_wings', async (ctx) => { await ctx.answerCbQuery(); try { await ctx.editMessageText('Выберите крылья:', auctionKeyboards.listKeyboard(constants.WINGS, 'wings_select', 'wings_select_back', 0)); } catch (e) { const msg = await ctx.reply('Выберите крылья:', auctionKeyboards.listKeyboard(constants.WINGS, 'wings_select', 'wings_select_back', 0)); stateManager.addTempMessage(ctx, msg.message_id); } });

bot.action('edit_slots', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.setAwaitingInput(ctx, 'mutationSlots');
  const msg = await ctx.reply('Выберите количество слотов:', Markup.inlineKeyboard([
    [Markup.button.callback('0/4', 'slots_0'), Markup.button.callback('1/4', 'slots_1')],
    [Markup.button.callback('2/4', 'slots_2'), Markup.button.callback('3/4', 'slots_3')],
    [Markup.button.callback('4/4', 'slots_4')],
    [Markup.button.callback('◀️ Назад', 'cancel_edit')]
  ]));
  stateManager.addTempMessage(ctx, msg.message_id);
});

function buildSlotsHandler(targetSlots, targetLabel) {
  return async (ctx) => {
    await ctx.answerCbQuery();
    const s = stateManager.getState(ctx);
    const draft = await AuctionDraft.findById(s.draftId);
    const mutations = draft.data.mutations || 'нет';
    const hasWings = draft.data.wings && draft.data.wings !== 'нет';
    let arr = mutations !== 'нет' ? mutations.split(', ').filter(m => m.trim()) : [];
    const usedSlots = arr.length + (hasWings ? 1 : 0);

    if (usedSlots > targetSlots) {
      const reason = `❌ Нельзя уменьшить до ${targetLabel}! Занято: ${usedSlots}`;
      await ctx.answerCbQuery(reason, { show_alert: true, cache_time: 10 });
      const msg = await ctx.reply(reason);
      stateManager.addTempMessage(ctx, msg.message_id);
      setTimeout(async () => { try { await ctx.telegram.deleteMessage(ctx.chat.id, msg.message_id); } catch (e) {} }, 3000);
      return;
    }

    await updateDraftField(ctx, s.draftId, { mutationSlots: targetLabel });
    await safeDeleteCurrentMessage(ctx);
  };
}

bot.action('slots_0', buildSlotsHandler(0, '0/4'));
bot.action('slots_1', buildSlotsHandler(1, '1/4'));
bot.action('slots_2', buildSlotsHandler(2, '2/4'));
bot.action('slots_3', buildSlotsHandler(3, '3/4'));
bot.action('slots_4', async (ctx) => {
  await ctx.answerCbQuery();
  const s = stateManager.getState(ctx);
  await updateDraftField(ctx, s.draftId, { mutationSlots: '4/4' });
  await safeDeleteCurrentMessage(ctx);
});

bot.action('edit_elder', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'elder'); const msg = await ctx.reply('Элдер (старейшина)?', keyboards.yesNoKeyboard('elder')); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action(/^elder_(yes|no)$/, async (ctx) => { const v = ctx.match[1] === 'yes' ? 'да' : 'нет'; const s = stateManager.getState(ctx); deleteAndAnswer(ctx).catch(() => {}); await updateDraftField(ctx, s.draftId, { elder: v }); });
