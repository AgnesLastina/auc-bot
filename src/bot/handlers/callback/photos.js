// src/bot/handlers/callback/photos.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const stateManager = require('../../../fsm/state.manager');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { Markup } = require('telegraf');
const { updateDraftField } = require('../draft.handler');
const { showPhotoMenu } = require('../photo.handler');
const { deleteMessages } = require('../../../utils/telegram-helpers');

const safeDeleteCurrentMessage = async (ctx) => { try { await ctx.deleteMessage(); } catch (e) {} };

// Удалить все временные сообщения (меню + превью фото)
async function clearTemp(ctx) {
  const tms = stateManager.getTempMessages(ctx);
  await deleteMessages(ctx, tms);
  stateManager.clearTempMessages(ctx);
}

bot.action('edit_photos', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  await showPhotoMenu(ctx, draft);
});

bot.action('photo_menu_main', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await clearTemp(ctx);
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

  if (mainPhotoExists) {
    try {
      const m = await ctx.replyWithPhoto(draft.data.mainPhoto, { caption: '📷 Основное фото' });
      stateManager.addTempMessage(ctx, m.message_id);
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
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  stateManager.setAwaitingInput(ctx, 'mainPhoto', { type: 'mainPhoto' });
  const msg = await ctx.reply('📷 Отправьте основное фото товара:', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]]));
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_main_delete', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  await auctionService.updateDraft(state.draftId, { mainPhoto: null });
  await updateDraftField(ctx, state.draftId, { mainPhoto: null });
  const m = await ctx.reply('✅ Основное фото удалено');
  stateManager.addTempMessage(ctx, m.message_id);
  const draft = await AuctionDraft.findById(state.draftId);
  await showPhotoMenu(ctx, draft);
});

bot.action('photo_menu_params', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);

  const paramPhotos = draft.data.paramPhotos || [];
  const count = paramPhotos.length;

  if (count > 0) {
    try {
      if (count === 1) {
        const m = await ctx.replyWithPhoto(paramPhotos[0], { caption: '📋 Фото параметров (1/10)' });
        stateManager.addTempMessage(ctx, m.message_id);
      } else {
        const msgs = await ctx.replyWithMediaGroup(paramPhotos.map((id, i) => ({
          type: 'photo', media: id,
          caption: i === 0 ? `📋 Фото параметров (${count}/10)` : ''
        })));
        (msgs || []).forEach(m => stateManager.addTempMessage(ctx, m.message_id));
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
    `📋 Фото параметров (${count}/10)\n\nФото параметров отображаются в ЛС при нажатии «Параметры».\n\n⚠️ *Скриншоты должны быть на английском языке!*`,
    Markup.inlineKeyboard(buttons)
  );
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_add', async (ctx) => {
  await ctx.answerCbQuery();
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  stateManager.setAwaitingInput(ctx, 'paramPhotos', { type: 'paramPhotos' });
  const msg = await ctx.reply('📋 Отправьте фото параметров (до 10):\nМожно по одному или несколько сразу.\n\n⚠️ *Скриншоты должны быть на английском языке!*', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]]));
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_replace', async (ctx) => {
  await ctx.answerCbQuery();
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  const state = stateManager.getState(ctx);
  await auctionService.updateDraft(state.draftId, { paramPhotos: [] });
  stateManager.setAwaitingInput(ctx, 'paramPhotos', { type: 'paramPhotos' });
  const msg = await ctx.reply('📋 Отправьте новые фото параметров (до 10):\n\n⚠️ *Скриншоты должны быть на английском языке!*', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'photo_menu_back')]]));
  stateManager.addTempMessage(ctx, msg.message_id);
});

bot.action('photo_params_delete', async (ctx) => {
  await ctx.answerCbQuery();
  const state = stateManager.getState(ctx);
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  await auctionService.updateDraft(state.draftId, { paramPhotos: [] });
  await updateDraftField(ctx, state.draftId, { paramPhotos: [] });
  const m = await ctx.reply('✅ Фото параметров удалены');
  stateManager.addTempMessage(ctx, m.message_id);
  const draft = await AuctionDraft.findById(state.draftId);
  await showPhotoMenu(ctx, draft);
});

// Возврат из меню фото к анкете + удаление всех временных (превью фото тоже)
bot.action('photo_menu_back', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.clearAwaitingInput(ctx);
  await clearTemp(ctx);
  await safeDeleteCurrentMessage(ctx);
  const state = stateManager.getState(ctx);
  const draft = await AuctionDraft.findById(state.draftId);
  if (draft) {
    const { showAuctionTemplate } = require('./template');
    await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
  }
});
