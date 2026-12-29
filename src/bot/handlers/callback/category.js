// src/bot/handlers/callback/category.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const stateManager = require('../../../fsm/state.manager');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const moment = require('moment');
const { Markup } = require('telegraf');
const { showAuctionTemplate } = require('./template');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

async function showFillMethodChoice(ctx, draftId, category) {
  const msg = await ctx.reply(
    '📋 *Как заполнить параметры?*\n\n' +
    'Вы можете ввести данные вручную или загрузить скриншоты из игры, и бот заполнит их автоматически.\n\n' +
    '⚠️ *Скриншоты должны быть на английском языке!* Русский интерфейс не обрабатывается.',
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('✏️ Ввести вручную', `fill_manual_${draftId}`)],
        [Markup.button.callback('📸 Заполнить с фото', `fill_ocr_${draftId}`)],
        [Markup.button.callback('❌ Отменить', 'action_cancel')]
      ])
    }
  );
  stateManager.addTempMessage(ctx, msg.message_id);
}

bot.action(/^category_(.+)$/, async (ctx) => {
  const category = ctx.match[1];
  const userId = ctx.from.id;
  await ctx.answerCbQuery();

  const user = await User.findOne({ telegramId: userId });
  if (user?.isAuctionBanned) {
    const banUntil = user.auctionBanUntil ? moment(user.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда';
    await ctx.reply(`🚫 Вы заблокированы!\n\nПричина: ${user.auctionBanReason || 'Нарушение правил'}\nРазбан: ${banUntil}`);
    return;
  }

  const draft = await auctionService.createDraft(userId, category);
  stateManager.createAuctionState(ctx, category);
  stateManager.updateState(ctx, {
    draftId: draft._id,
    category: category,
    pendingOcrData: null,
    ocrMissingFields: [],
    ocrDraftId: null,
    ocrType: null,
    manualMode: false
  });

  await safeDeleteCurrentMessage(ctx);
  await showFillMethodChoice(ctx, draft._id, category);
});

bot.action(/^continue_draft_(.+)$/, async (ctx) => {
  const draft = await AuctionDraft.findById(ctx.match[1]);
  await ctx.answerCbQuery();
  await safeDeleteCurrentMessage(ctx);
  stateManager.createAuctionState(ctx, draft.category);
  stateManager.updateState(ctx, { draftId: draft._id, category: draft.category, manualMode: false });
  await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
});

bot.action(/^delete_draft_(.+)$/, async (ctx) => {
  await auctionService.cancelDraft(ctx.match[1]);
  await ctx.answerCbQuery();
  stateManager.clearState(ctx);
  await ctx.editMessageText('Выберите категорию:', keyboards.categoryKeyboard());
});

bot.action(/^fill_manual_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  await ctx.answerCbQuery();
  const draft = await AuctionDraft.findById(draftId);
  if (!draft) { await ctx.reply('❌ Черновик не найден'); return; }
  await safeDeleteCurrentMessage(ctx);
  stateManager.updateState(ctx, { draftId: draft._id, category: draft.category, manualMode: true });
  await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
});

bot.action(/^fill_ocr_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  await ctx.answerCbQuery();
  const draft = await AuctionDraft.findById(draftId);
  if (!draft) { await ctx.reply('❌ Черновик не найден'); return; }

  await safeDeleteCurrentMessage(ctx);
  stateManager.updateState(ctx, {
    draftId: draft._id,
    category: draft.category,
    manualMode: false
  });
  stateManager.setAwaitingInput(ctx, 'ocrData', { type: 'ocrData' });

  let text;
  if (draft.category === 'horse') {
    text =
      '📸 *Заполнение по фото лошади*\n\n' +
      'Отправьте 1, 2 или 3 скриншота *одним сообщением* (можно сразу несколько):\n' +
      '• Окно Info лошади (Stables → Info)\n' +
      '• Вкладка Mutations (если нужно)\n\n' +
      '*Будут заполнены:*\n' +
      '• Вид (SPECIES)\n' +
      '• Пол (GENDER)\n' +
      '• Размер (SIZE)\n' +
      '• Фертильность (INFERTILE)\n' +
      '• Элдер (ELDER)\n' +
      '• Крылья (WINGS)\n' +
      '• Мутации (MUTATIONS)\n' +
      '• Количество слотов (N/4)\n\n' +
      '⚠️ *Скриншоты должны быть на английском языке!*\n' +
      'Настройки игры (⚙️) → язык → English.';
  } else if (draft.category === 'accessory') {
    text =
      '📸 *Заполнение по фото аксессуара*\n\n' +
      'Отправьте скриншот с информацией об аксессуаре (одно или несколько фото одним сообщением).\n\n' +
      '*Будут заполнены:*\n' +
      '• Название\n' +
      '• Тип\n' +
      '• Тема\n' +
      '• Количество\n\n' +
      '⚠️ *Скриншоты должны быть на английском языке!*';
  } else {
    text =
      '📸 *Заполнение по фото зелья*\n\n' +
      'Отправьте скриншот с информацией о зелье (одно или несколько фото одним сообщением).\n\n' +
      '*Будут заполнены:*\n' +
      '• Название\n' +
      '• Количество\n' +
      '• Категория\n\n' +
      '⚠️ *Скриншоты должны быть на английском языке!*';
  }

  const msg = await ctx.reply(text, {
    parse_mode: 'Markdown',
    ...Markup.inlineKeyboard([
      [Markup.button.callback('✏️ Заполнить вручную', `manual_fill_${draftId}`)],
      [Markup.button.callback('❌ Отменить', 'action_cancel')]
    ])
  });
  stateManager.addTempMessage(ctx, msg.message_id);
});

module.exports = { showFillMethodChoice, safeDeleteCurrentMessage };
