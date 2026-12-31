// src/bot/handlers/callback/photos.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const stateManager = require('../../../fsm/state.manager');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { Markup } = require('telegraf');
const { updateDraftField } = require('../draft.handler');
const { showPhotoMenu } = require('../photo.handler');
const { deleteMessages } = require('../../../utils/telegram-helpers');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

bot.action('edit_photos', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  const tms = stateManager.getTempMessages(ctx);
  await deleteMessages(ctx, tms);
  stateManager.clearTempMessages(ctx);
  await showPhotoMenu(ctx, draft);
});

bot.action('photo_menu_main', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await safeDeleteCurrentMessage(ctx);

  const mainPhotoExists = !!draft.data.mainPhoto;
  const buttons = [];

  if (!mainPhotoExists) {
    buttons.push([Markup.button.callback('➕ Добавить', 'photo_main_add')]);
  } else {
    buttons.push([Markup.button.callback('🔄 Заменить', 'photo_main_add')]);
    buttons.push([Markup.button.callback('🗑 Удалить', 'photo_main_delete')]);
  }
  buttons.push([Markup.button.callback('◀️ Назад', 'photo_menu_back')]);

  // ✅ Показываем текущее основное фото
  if (mainPhotoExists) {
    try {
      await ctx.replyWithPhoto(draft.data.mainPhoto, { caption: '📷 Основное фото' });
    } catch (e) {}
  }

  const msg = await ctx.reply(
    `📷 Основное фото\n\nСтатус: ${mainPhotoExists ? '✅ Установлено' : '❌ Отсутствует'}\n\nОсновное фото отображается в аукционе.`,
    Markup.inlineKeyboard(buttons)
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_main_add', async (ctx) => {
  await ctx.answerCbQuery();
  await safeDeleteCurrentMessage(ctx);
  stateManager.setAwaitingInput(ctx, 'mainPhoto', { type: 'mainPhoto' });
  const msg = await ctx.reply(
    '📷 Отправьте основное фото товара:',
    Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]])
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_main_delete', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  await safeDeleteCurrentMessage(ctx);
  await auctionService.updateDraft(state.draftId, { mainPhoto: null });
  await updateDraftField(ctx, state.draftId, { mainPhoto: null });
  const msg = await ctx.reply('✅ Основное фото удалено');
  stateManager.addTempMessage(ctx, msg.message_id);
  const draft = await AuctionDraft.findById(state.draftId);
  await showPhotoMenu(ctx, draft);
});

bot.action('photo_menu_params', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await safeDeleteCurrentMessage(ctx);

  const paramPhotos = draft.data.paramPhotos || [];
  const count = paramPhotos.length;

  // ✅ Показываем сами фото параметров
  if (count > 0) {
    try {
      if (count === 1) {
        await ctx.replyWithPhoto(paramPhotos[0], { caption: '📋 Фото параметров (1/10)' });
      } else {
        const media = paramPhotos.map((id, i) => ({
          type: 'photo',
          media: id,
          caption: i === 0 ? `📋 Фото параметров (${count}/10)` : ''
        }));
        await ctx.replyWithMediaGroup(media);
      }
    } catch (e) {}
  }

  const buttons = [[Markup.button.callback('➕ Добавить', 'photo_params_add')]];

  if (count > 0) {
    buttons.push([Markup.button.callback('🔄 Заменить все', 'photo_params_replace')]);
    buttons.push([Markup.button.callback('🗑 Удалить все', 'photo_params_delete')]);
  }
  buttons.push([Markup.button.callback('◀️ Назад', 'photo_menu_back')]);

  const msg = await ctx.reply(
    `📋 Фото параметров (${count}/10)\n\nФото параметров отображаются в ЛС при нажатии на кнопку "Параметры".\n\n⚠️ *Скриншоты должны быть на английском языке!*`,
    Markup.inlineKeyboard(buttons)
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_add', async (ctx) => {
  await ctx.answerCbQuery();
  await safeDeleteCurrentMessage(ctx);
  stateManager.setAwaitingInput(ctx, 'paramPhotos', { type: 'paramPhotos' });
  const msg = await ctx.reply(
    '📋 Отправьте фото параметров (до 10):\nМожно отправлять по одному или несколько сразу.\n\n' +
    '⚠️ *Скриншоты должны быть на английском языке!* Русский интерфейс не проверяется.',
    Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]])
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_replace', async (ctx) => {
  await ctx.answerCbQuery();
  await safeDeleteCurrentMessage(ctx);
  const state = stateManager.getState(ctx);
  await auctionService.updateDraft(state.draftId, { paramPhotos: [] });
  stateManager.setAwaitingInput(ctx, 'paramPhotos', { type: 'paramPhotos' });
  const msg = await ctx.reply(
    '📋 Отправьте новые фото параметров (до 10):\n\n' +
    '⚠️ *Скриншоты должны быть на английском языке!*',
    Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]])
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_delete', async (ctx) => {
  await ctx.answerCbQuery();
  await safeDeleteCurrentMessage(ctx);
  const state = stateManager.getState(ctx);
  await auctionService.updateDraft(state.draftId, { paramPhotos: [] });
  await updateDraftField(ctx, state.draftId, { paramPhotos: [] });
  const msg = await ctx.reply('✅ Фото параметров удалены');
  stateManager.addTempMessage(ctx, msg.message_id);
  const draft = await AuctionDraft.findById(state.draftId);
  await showPhotoMenu(ctx, draft);
});

bot.action('photo_menu_back', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.clearAwaitingInput(ctx);
  await safeDeleteCurrentMessage(ctx);
  const state = stateManager.getState(ctx);
  const tms = stateManager.getTempMessages(ctx);
  await deleteMessages(ctx, tms);
  stateManager.clearTempMessages(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await showPhotoMenu(ctx, draft);
});
