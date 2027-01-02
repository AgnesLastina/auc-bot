const AuctionDraft = require('../../db/models/AuctionDraft');
const stateManager = require('../../fsm/state.manager');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const moment = require('moment');
const { deleteMessages } = require('../../utils/telegram-helpers');
const { showAuctionTemplate } = require('./callback');
const { isAdmin, replaceInterface, sendScreen } = require('../commands/_utils');

async function showCategoryChoice(ctx) {
  await replaceInterface(ctx, '📂 У вас нет сохранённых черновиков.\n\nВыберите категорию нового аукциона:', {
    ...keyboards.categoryKeyboard()
  });
}

async function showDraftsList(ctx, userId, fromMenu = false) {
  const allDrafts = await AuctionDraft.find({ userId, status: { $in: ['draft', 'needs_revision'] } }).sort({ createdAt: -1 }).limit(20);
  const drafts = allDrafts.filter(d => d.data && (d.data.species || d.data.name));

  if (drafts.length === 0) {
    return showCategoryChoice(ctx);
  }

  let message = '📂 <b>Ваши черновики:</b>\n\n';
  for (let i = 0; i < drafts.length; i++) {
    const d = drafts[i];
    const cat = d.category === 'horse' ? '🐴 Лошадь' : d.category === 'accessory' ? '💍 Аксессуар' : '🧪 Зелье';
    const name = d.data.name || d.data.species || 'Без названия';
    const status = d.status === 'needs_revision' ? '✏️ требует доработки' : '📝 черновик';
    message += `${i + 1}. ${cat} — <b>${name}</b>\n   ${status} | ${moment(d.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }

  const buttons = drafts.map((d) => {
    const idx = drafts.indexOf(d) + 1;
    return [Markup.button.callback(`▶️ #${idx} продолжить`, `draft_continue_${d._id}`), Markup.button.callback(`🗑 #${idx}`, `draft_delete_${d._id}`)];
  });
  buttons.push([Markup.button.callback('🆕 Создать новый', 'draft_new')]);
  // ✅ «Назад» → к выбору категории
  buttons.push([Markup.button.callback('◀️ Назад', 'draft_back_to_categories')]);

  await replaceInterface(ctx, message, { ...Markup.inlineKeyboard(buttons) });
}

module.exports = (bot) => {
  bot.action('show_drafts', async (ctx) => { await ctx.answerCbQuery(); await showDraftsList(ctx, ctx.from.id); });

  bot.action(/^draft_continue_(.+)$/, async (ctx) => {
    const draft = await AuctionDraft.findById(ctx.match[1]);
    await ctx.answerCbQuery();
    if (!draft || draft.userId !== ctx.from.id) return ctx.reply('❌ Черновик не найден');
    await deleteMessages(ctx, stateManager.getTempMessages(ctx));
    stateManager.clearTempMessages(ctx);
    stateManager.createAuctionState(ctx, draft.category);
    stateManager.updateState(ctx, { draftId: draft._id, category: draft.category, manualMode: draft.data.isManualFill || false });
    await showAuctionTemplate(ctx, draft.category, draft, ctx.from.id);
  });

  bot.action(/^draft_delete_(.+)$/, async (ctx) => {
    const draftId = ctx.match[1];
    const draft = await AuctionDraft.findById(draftId);
    await ctx.answerCbQuery();
    if (!draft) return ctx.reply('❌ Черновик не найден');
    if (draft.userId !== ctx.from.id) return ctx.reply('❌ Нет доступа к этому черновику');
    const res = await AuctionDraft.deleteOne({ _id: draftId, userId: ctx.from.id });
    if (res.deletedCount === 0) return ctx.reply('❌ Не удалось удалить черновик');
    await showDraftsList(ctx, ctx.from.id);
  });

  bot.action('draft_new', async (ctx) => {
    await ctx.answerCbQuery();
    await showCategoryChoice(ctx);
  });

  bot.action('draft_back_to_categories', async (ctx) => {
    await ctx.answerCbQuery();
    await showCategoryChoice(ctx);
  });

  // Алиас на случай старых кнопок
  bot.action('draft_close', async (ctx) => {
    await ctx.answerCbQuery();
    await showCategoryChoice(ctx);
  });

  return { showDraftsList, showCategoryChoice };
};

module.exports.showDraftsList = showDraftsList;
module.exports.showCategoryChoice = showCategoryChoice;
