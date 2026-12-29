// src/bot/handlers/callback/accessory-potion.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const constants = require('../../../utils/constants');
const { updateDraftField } = require('../draft.handler');
const { deleteAndAnswer } = require('../../../utils/telegram-helpers');

bot.action(/^accessory_name_select_(\d+)$/, async (ctx) => {
  const v = constants.ACCESSORY_ALL[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { name: v });
});

bot.action(/^potion_select_(\d+)$/, async (ctx) => {
  const v = constants.POTION_ALL[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { name: v });
});

bot.action(/^accessory_type_select_(\d+)$/, async (ctx) => {
  const v = constants.ACCESSORY_TYPES[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { accessoryType: v });
});

bot.action(/^accessory_theme_select_(\d+)$/, async (ctx) => {
  const v = constants.ACCESSORY_THEMES[parseInt(ctx.match[1])];
  const s = stateManager.getState(ctx);
  if (!v) return ctx.answerCbQuery('Error');
  deleteAndAnswer(ctx, `Выбрано: ${v}`).catch(() => {});
  await updateDraftField(ctx, s.draftId, { theme: v });
});
