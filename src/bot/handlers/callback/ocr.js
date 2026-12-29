// src/bot/handlers/callback/ocr.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const stateManager = require('../../../fsm/state.manager');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { goToManualEdit } = require('../ocrPreview');
const { showAuctionTemplate } = require('./template');
const { Markup } = require('telegraf');

bot.action(/^apply_ocr_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  const pendingData = stateManager.getPendingOcr(draftId);
  const alreadyApplied = stateManager.isPendingOcrApplied(draftId);

  if (!pendingData || Object.keys(pendingData).length === 0) {
    if (alreadyApplied) {
      try { await ctx.answerCbQuery('✅ Данные уже применены'); } catch (e) {}
      return;
    }
    try { await ctx.answerCbQuery('❌ Данные не найдены'); } catch (e) {}
    return;
  }

  try {
    await auctionService.updateDraft(draftId, pendingData);
    stateManager.markPendingOcrAsApplied(draftId);
  } catch (dbError) {
    console.error('DB save error:', dbError);
    try { await ctx.answerCbQuery('❌ Ошибка сохранения данных'); } catch (e) {}
    return;
  }

  stateManager.updateState(ctx, {
    pendingOcrData: null,
    ocrMissingFields: null,
    ocrType: null
  });

  try {
    await ctx.editMessageText('✅ *Данные применены!*', { parse_mode: 'Markdown' });
  } catch (e) {}

  try {
    const draft = await AuctionDraft.findById(draftId);
    if (draft) {
      await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
      const msg = await ctx.reply(
        '✅ Проверьте заполненные поля и дополните остальные вручную.',
        Markup.inlineKeyboard([
          [Markup.button.callback('✏️ Редактировать', `fill_manual_${draftId}`)]
        ])
      );
      stateManager.addTempMessage(ctx, msg.message_id);
    }
  } catch (e) {}

  try { await ctx.answerCbQuery('✅ Данные применены'); } catch (e) {}
});

bot.action(/^edit_manual_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  await goToManualEdit(ctx, draftId);
});

bot.action('retry_ocr', async (ctx) => {
  await ctx.answerCbQuery();
  stateManager.updateState(ctx, {
    pendingOcrData: null,
    ocrMissingFields: null,
    ocrDraftId: null,
    ocrType: null
  });
  try { await ctx.editMessageText('📸 Отправьте другие фото.'); } catch (e) {}
});
