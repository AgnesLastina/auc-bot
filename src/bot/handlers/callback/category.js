// src/bot/handlers/callback/category.js
const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const templateService = require('../../../services/template.service');
const stateManager = require('../../../fsm/state.manager');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const moment = require('moment');
const { Markup } = require('telegraf');
const { showAuctionTemplate } = require('./template');
const { requireUsername } = require('../../commands/_utils');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

async function showFillMethodChoice(ctx, draftId, category) {
  const idPart = draftId ? draftId.toString() : 'new';
  const msg = await ctx.reply(
    '📋 *Как заполнить параметры?*\n\n' +
    'Вы можете ввести данные вручную, загрузить скриншоты из игры (бот заполнит автоматически) или выбрать сохранённый шаблон.\n\n' +
    '⚠️ *Скриншоты должны быть на английском языке!* Русский интерфейс не обрабатывается.',
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('✏️ Ввести вручную', `fill_manual_${idPart}`)],
        [Markup.button.callback('📸 Заполнить с фото', `fill_ocr_${idPart}`)],
        [Markup.button.callback('📁 Шаблоны', `category_templates_${category}_${idPart}`)],
        [Markup.button.callback('❌ Отменить', 'action_cancel')]
      ])
    }
  );
  stateManager.addTempMessage(ctx, msg.message_id);
}

bot.action(/^category_(horse|accessory|potion)$/, async (ctx) => {
  const category = ctx.match[1];
  const userId = ctx.from.id;
  await ctx.answerCbQuery();

  if (!(await requireUsername(ctx))) return;

  const user = await User.findOne({ telegramId: userId });
  if (user?.isAuctionBanned) {
    const banUntil = user.auctionBanUntil ? moment(user.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'навсегда';
    await ctx.reply(`🚫 Вы заблокированы!\n\nПричина: ${user.auctionBanReason || 'Нарушение правил'}\nРазбан: ${banUntil}`);
    return;
  }

  stateManager.createAuctionState(ctx, category);
  stateManager.updateState(ctx, {
    draftId: null,
    category: category,
    pendingOcrData: null,
    ocrMissingFields: [],
    ocrDraftId: null,
    ocrType: null,
    manualMode: false
  });

  await safeDeleteCurrentMessage(ctx);
  await showFillMethodChoice(ctx, null, category);
});

bot.action(/^category_templates_([^_]+)_(.+)$/, async (ctx) => {
  const category = ctx.match[1];
  const idPart = ctx.match[2];
  await ctx.answerCbQuery();

  const templates = (await templateService.listUserTemplates(ctx.from.id, 50))
    .filter(t => t.category === category);

  if (templates.length === 0) {
    const msg = await ctx.reply(
      '📁 У вас нет сохранённых шаблонов для этой категории.\n\nШаблон можно сохранить при создании аукциона.',
      Markup.inlineKeyboard([
        [Markup.button.callback('✏️ Ввести вручную', `fill_manual_${idPart}`)],
        [Markup.button.callback('📸 Заполнить с фото', `fill_ocr_${idPart}`)],
        [Markup.button.callback('◀️ Назад', `category_${category}`)],
        [Markup.button.callback('❌ Отменить', 'action_cancel')]
      ])
    );
    stateManager.addTempMessage(ctx, msg.message_id);
    return;
  }

  let message =
    '📁 *Ваши шаблоны:*\n' +
    'ℹ️ _Шаблоны хранятся 3 недели с момента создания, затем удаляются автоматически._\n\n';

  templates.forEach((t, i) => {
    const cat = t.category === 'horse' ? '🐴' : t.category === 'accessory' ? '💍' : '🧪';
    const expiresAt = t.expiresAt
      ? moment(t.expiresAt).format('DD.MM.YYYY')
      : moment(t.createdAt).add(21, 'days').format('DD.MM.YYYY');
    const photosCount = (t.data?.paramPhotos || []).length;
    message +=
      `${i + 1}. ${cat} *${t.name}*\n` +
      `   ${t.isVerified ? '✅' : '⏳'} | ${moment(t.createdAt).format('DD.MM.YYYY')}` +
      `${t.usageCount > 0 ? ` | исп. ${t.usageCount} раз` : ''}\n` +
      `   📸 Фото параметров: ${photosCount > 0 ? photosCount + ' шт.' : 'нет'}\n` +
      `   🗓 Удаление: *${expiresAt}*\n\n`;
  });

  const buttons = templates.map((t, i) => {
    return [
      Markup.button.callback(`▶️ ${i + 1}`, `template_use_${t._id}`),
      Markup.button.callback(`✏️ ${i + 1}`, `template_rename_${t._id}`),
      Markup.button.callback(`🗑 ${i + 1}`, `template_delete_${t._id}`)
    ];
  });
  buttons.push([Markup.button.callback('◀️ Назад', `category_${category}`)]);
  buttons.push([Markup.button.callback('❌ Отменить', 'action_cancel')]);

  const msg = await ctx.reply(message, { parse_mode: 'Markdown', ...Markup.inlineKeyboard(buttons) });
  stateManager.addTempMessage(ctx, msg.message_id);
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
  const idPart = ctx.match[1];
  await ctx.answerCbQuery();

  if (!(await requireUsername(ctx))) return;

  let draft;
  if (idPart === 'new') {
    const st = stateManager.getState(ctx);
    draft = await auctionService.createDraft(ctx.from.id, st.category);
    stateManager.updateState(ctx, { draftId: draft._id });
  } else {
    draft = await AuctionDraft.findById(idPart);
  }

  if (!draft) { await ctx.reply('❌ Черновик не найден'); return; }
  await safeDeleteCurrentMessage(ctx);
  stateManager.updateState(ctx, { draftId: draft._id, category: draft.category, manualMode: true });
  await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
});

bot.action(/^fill_ocr_(.+)$/, async (ctx) => {
  const idPart = ctx.match[1];
  await ctx.answerCbQuery();

  if (!(await requireUsername(ctx))) return;

  let draft;
  if (idPart === 'new') {
    const st = stateManager.getState(ctx);
    draft = await auctionService.createDraft(ctx.from.id, st.category);
    stateManager.updateState(ctx, { draftId: draft._id });
  } else {
    draft = await AuctionDraft.findById(idPart);
  }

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
      [Markup.button.callback('✏️ Заполнить вручную', `manual_fill_${draft._id}`)],
      [Markup.button.callback('❌ Отменить', 'action_cancel')]
    ])
  });
  stateManager.addTempMessage(ctx, msg.message_id);
});

module.exports = { showFillMethodChoice, safeDeleteCurrentMessage };
