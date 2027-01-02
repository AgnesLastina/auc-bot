const bot = require('../../bot');
const auctionService = require('../../../services/auction.service');
const templateService = require('../../../services/template.service');
const settingsService = require('../../../services/settings.service');
const stateManager = require('../../../fsm/state.manager');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const config = require('../../../config');
const { validateRequiredFields, formatMissingFields } = require('../../../utils/helpers');
const { sendToAdminChat } = require('./admin-send');
const { showAuctionTemplate } = require('./template');
const { isAdmin, replaceInterface, requireUsername } = require('../../commands/_utils');

const safeDeleteCurrentMessage = async (ctx) => { try { await ctx.deleteMessage(); } catch (e) {} };

function normalizePhotos(d) {
  const data = { ...(d.data || {}) };
  if (!Array.isArray(data.paramPhotos)) data.paramPhotos = Array.isArray(d.paramPhotos) ? d.paramPhotos : [];
  if (!data.mainPhoto && d.mainPhoto) data.mainPhoto = d.mainPhoto;
  d.data = data;
  return d;
}

async function backToCategories(ctx) {
  const s = stateManager.getState(ctx);
  if (s?.draftId) { try { await auctionService.updateDraft(s.draftId, {}); } catch (e) {} }
  await safeDeleteCurrentMessage(ctx);
  stateManager.clearState(ctx);
  try { await require('../drafts').showDraftsList(ctx, ctx.from.id); }
  catch (e) { await ctx.reply('📂 У вас нет сохранённых черновиков.\n\nВыберите категорию нового аукциона:', keyboards.categoryKeyboard()); }
}

// Кнопка «Назад» к главному профилю (как /start)
async function backToMainProfile(ctx) {
  await safeDeleteCurrentMessage(ctx);
  stateManager.clearState(ctx);
  const User = require('../../../db/models/User');
  const u = await User.findOne({ telegramId: ctx.from.id });
  const { renderMainMenu } = require('../../commands/menu');
  await renderMainMenu(ctx, u);
}

bot.action('action_publish', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;

  const s = stateManager.getState(ctx);
  if (!s?.draftId) { await ctx.reply('❌ Черновик не найден'); stateManager.clearState(ctx); return; }
  let d = await AuctionDraft.findById(s.draftId);
  if (!d) { await ctx.reply('❌ Черновик не найден'); stateManager.clearState(ctx); return; }

  d = normalizePhotos(d);
  await d.save();

  const m = validateRequiredFields(d.category, d.data);
  if (m.length > 0) { await ctx.reply(formatMissingFields(m)); return; }

  const endDate = d.data?.endDate ? new Date(d.data.endDate) : null;
  if (!endDate || endDate.getTime() <= Date.now()) {
    await ctx.reply('❌ *Дата окончания аукциона уже прошла!*\n\nИзмените дату окончания через «📅 Конец аукциона».', { parse_mode: 'Markdown' });
    return;
  }

  const maxEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  if (endDate.getTime() > maxEnd.getTime()) {
    await ctx.reply('❌ *Аукцион не может длиться дольше 7 дней!*', { parse_mode: 'Markdown' });
    return;
  }

  const isManual = !!s.manualMode;

  if (isManual && d.category === 'horse') {
    const paramPhotos = d.data.paramPhotos || [];
    if (paramPhotos.length === 0) {
      await ctx.reply('❌ *Фото параметров обязательно!*\n\nДобавьте хотя бы одно фото параметров через «📸 Фото» → «📋 Фото параметров».', { parse_mode: 'Markdown' });
      return;
    }
  }

  let skipVerification = false;
  if (isManual) {
    try {
      const unchangedVerified = await templateService.isUnchangedVerified(ctx.from.id, d.data, d.category);
      if (unchangedVerified) skipVerification = true;
    } catch (e) { console.error('Template check error:', e.message); }
  }

  const settings = await settingsService.get();
  const autoPublish = (settings.publishMode === 'auto') || skipVerification;

  if (autoPublish) {
    try {
      const auction = await auctionService.approveAuction(d._id, 0);

      if (d.data.pinRequested && (d.data.pinDays || 0) > 0) {
        try {
          const pinService = require('../../../services/pin.service');
          await pinService.requestPin(auction, d.data.pinDays);
          await pinService.processQueue(bot);
        } catch (e) { console.error('pin error:', e.message); }
      }

      try {
        await ctx.telegram.sendMessage(
          config.ADMIN_CHAT_ID,
          `✅ *Аукцион опубликован автоматически.*\n\n[🔗 Перейти к посту](${auction.channelPostUrl || ''})`,
          { parse_mode: 'Markdown', disable_web_page_preview: true }
        );
      } catch (e) {}
      try {
        await ctx.telegram.sendMessage(ctx.from.id, `✅ Ваш аукцион опубликован на канале!\n\n${auction.channelPostUrl || ''}`);
      } catch (e) {}

      await safeDeleteCurrentMessage(ctx);
      stateManager.clearState(ctx);
      await ctx.reply('✅ Опубликовано.\n\nВыберите действие в главном меню:', { reply_markup: { inline_keyboard: [[{ text: '◀️ Назад', callback_data: 'go_main_profile' }]] } });
      return;
    } catch (err) {
      console.error('Auto-publish error:', err);
      await ctx.reply('⚠️ Не удалось опубликовать автоматически: ' + err.message + '\nОтправляю на проверку.');
    }
  }

  await sendToAdminChat(ctx, d, isManual);
  await auctionService.submitForReview(d._id);

  if (isManual) { d.data.isManualFill = true; await d.save(); }

  await safeDeleteCurrentMessage(ctx);
  stateManager.clearState(ctx);
  // ✅ Только кнопка «Назад» к главному профилю
  await ctx.reply('✅ Отправлено на проверку.', {
    reply_markup: { inline_keyboard: [[{ text: '◀️ Назад', callback_data: 'go_main_profile' }]] }
  });
});

// Возврат к главному профилю (/start)
bot.action('go_main_profile', async (ctx) => {
  await ctx.answerCbQuery();
  await backToMainProfile(ctx);
});

bot.action('action_back_to_categories', async (ctx) => { await ctx.answerCbQuery(); await backToCategories(ctx); });
bot.action('action_cancel', async (ctx) => { await ctx.answerCbQuery(); await backToCategories(ctx); });
bot.action('back_to_categories', async (ctx) => { await ctx.answerCbQuery(); await backToCategories(ctx); });

bot.action(/^fix_draft_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  const d = await AuctionDraft.findById(draftId);
  await ctx.answerCbQuery();
  await ctx.deleteMessage();
  if (!d) { await ctx.reply('❌ Черновик не найден'); return; }
  if (d.userId !== ctx.from.id) { await ctx.reply('❌ Нет доступа к этому черновику'); return; }
  if (d.status !== 'needs_revision') { await ctx.reply('❌ Не требует доработки'); return; }
  d.status = 'draft';
  d.revisionComment = null;
  await d.save();
  stateManager.createAuctionState(ctx, d.category);
  stateManager.updateState(ctx, { draftId: d._id, category: d.category, manualMode: true });
  await showAuctionTemplate(ctx, d.category, d, ctx.from.id);
  await ctx.reply('🔧 Внесите изменения и нажмите "Опубликовать".');
});
