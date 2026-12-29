// src/bot/handlers/callback/species.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const constants = require('../../../utils/constants');
const { updateDraftField } = require('../draft.handler');
const { deleteAndAnswer } = require('../../../utils/telegram-helpers');

bot.action(/^species_select_(\d+)$/, async (ctx) => {
  const v = constants.HORSE_SPECIES[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { species: v });
});

bot.action(/^size_select_(\d+)$/, async (ctx) => {
  const v = constants.HORSE_SIZES[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { size: v });
});

bot.action(/^wings_select_(\d+)$/, async (ctx) => {
  const v = constants.WINGS[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { wings: v });
});

bot.action(/^mutation_select_(\d+)$/, async (ctx) => {
  const index = parseInt(ctx.match[1]);
  const mutation = constants.MUTATIONS[index];
  const state = stateManager.getState(ctx);
  if (!mutation) return ctx.answerCbQuery('Error');

  const slot = state.awaitingInput?.mutationSlot || 1;
  const draft = await AuctionDraft.findById(state.draftId);
  const cur = draft.data.mutations || 'нет';
  const hasWings = draft.data.wings && draft.data.wings !== 'нет';
  const totalSlots = parseInt(draft.data.mutationSlots?.split('/')[0] || '0');
  let arr = cur !== 'нет' ? cur.split(', ').filter(m => m.trim()) : [];
  const isReplacing = !!arr[slot - 1];

  if (!isReplacing) {
    const usedSlots = arr.length + (hasWings ? 1 : 0);
    if (usedSlots >= totalSlots) {
      await ctx.answerCbQuery(`❌ Все слоты заняты (${usedSlots}/${totalSlots}). Крылья тоже занимают слот!`, { show_alert: true });
      return;
    }
  }

  arr[slot - 1] = mutation;
  const str = arr.filter(m => m).join(', ') || 'нет';
  deleteAndAnswer(ctx, `Мутация ${slot}: ${mutation}`).catch(() => {});
  await updateDraftField(ctx, state.draftId, { mutations: str });
});

// ВАЖНО: в species.js используется AuctionDraft — добавим импорт
const AuctionDraft = require('../../../db/models/AuctionDraft');
