// src/bot/handlers/callback/template-save.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const templateService = require('../../../services/template.service');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const { Markup } = require('telegraf');

bot.action('save_template', async (ctx) => {
  await ctx.answerCbQuery();
  const s = stateManager.getState(ctx);
  if (!s?.draftId) { await ctx.reply('❌ Черновик не найден'); return; }

  const draft = await AuctionDraft.findById(s.draftId);
  if (!draft) { await ctx.reply('❌ Черновик не найден'); return; }

  const data = draft.data || {};
  if (!data.species && !data.name) {
    await ctx.reply(
      '❌ Нечего сохранять — заполните хотя бы основные поля.',
      Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]])
    );
    return;
  }

  try {
    const { template, created } = await templateService.saveTemplate(
      ctx.from.id, draft.category, data
    );

    const msg = await ctx.reply(
      created
        ? `💾 *Шаблон сохранён!*\n\nИмя: *${template.name}*\nID: #${template._id.toString().slice(-6)}\n\n` +
          `Найти все шаблоны можно в разделе «📋 Мои аукционы» → «📁 Шаблоны».`
        : `💾 *Шаблон обновлён!*\n\nИмя: *${template.name}*`,
      { parse_mode: 'Markdown' }
    );
    stateManager.addTempMessage(ctx, msg.message_id);
  } catch (error) {
    console.error('Save template error:', error);
    await ctx.reply('❌ Ошибка при сохранении шаблона');
  }
});
