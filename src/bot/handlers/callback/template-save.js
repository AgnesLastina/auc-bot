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
    await ctx.reply('❌ Нечего сохранять — заполните хотя бы основные поля.', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'action_back_to_categories')]]));
    return;
  }

  ctx.session.awaitingTemplateName = { draftId: draft._id, category: draft.category };
  const msg = await ctx.reply(
    '💾 *Сохранение шаблона*\n\nВведите название шаблона (до 100 символов) или нажмите «Авто»:',
    {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([
        [Markup.button.callback('🤖 Авто', 'template_save_auto')],
        [Markup.button.callback('❌ Отмена', 'template_save_cancel')]
      ])
    }
  );
  stateManager.addTempMessage(ctx, msg.message_id);
  ctx.session.templateNameMsgId = msg.message_id;
});

bot.action('template_save_cancel', async (ctx) => {
  await ctx.answerCbQuery();
  delete ctx.session.awaitingTemplateName;
  try { await ctx.deleteMessage(); } catch (e) {}
});

bot.action('template_save_auto', async (ctx) => {
  await ctx.answerCbQuery();
  const pending = ctx.session.awaitingTemplateName;
  delete ctx.session.awaitingTemplateName;
  try { await ctx.deleteMessage(); } catch (e) {}
  if (!pending) { await ctx.reply('❌ Черновик не найден'); return; }
  await saveTemplateWithName(ctx, pending.draftId, pending.category, null);
});

bot.on('text', async (ctx, next) => {
  const pending = ctx.session?.awaitingTemplateName;
  if (!pending) return next();
  const text = ctx.message?.text;
  if (!text || text.startsWith('/')) return next();
  delete ctx.session.awaitingTemplateName;
  // Удаляем введённое пользователем сообщение
  try { await ctx.deleteMessage(); } catch (e) {}
  // Удаляем сообщение «Введите название…»
  if (ctx.session.templateNameMsgId) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.templateNameMsgId); } catch (e) {}
    delete ctx.session.templateNameMsgId;
  }
  await saveTemplateWithName(ctx, pending.draftId, pending.category, text.slice(0, 100));
});

async function saveTemplateWithName(ctx, draftId, category, name) {
  const draft = await AuctionDraft.findById(draftId);
  if (!draft) { await ctx.reply('❌ Черновик не найден'); return; }

  const dataToSave = {
    ...draft.data,
    mainPhoto: draft.data?.mainPhoto || null,
    paramPhotos: Array.isArray(draft.data?.paramPhotos) ? draft.data.paramPhotos : []
  };

  try {
    const { template, created } = await templateService.saveTemplate(ctx.from.id, category, dataToSave, name);
    const photosCount = (template.data?.paramPhotos || []).length;
    const expiresAt = template.expiresAt ? new Date(template.expiresAt).toLocaleDateString('ru-RU') : '';

    const text = created
      ? `💾 *Шаблон сохранён!*\n\nИмя: *${template.name}*\n📸 Фото параметров: ${photosCount > 0 ? photosCount + ' шт.' : 'нет'}\n🗓 Удаление: *${expiresAt}*\n\nНайти шаблоны можно в «🛒 Создать аукцион» → категория → «📁 Шаблоны».`
      : `💾 *Шаблон обновлён!*\n\nИмя: *${template.name}*\n📸 Фото параметров: ${photosCount > 0 ? photosCount + ' шт.' : 'нет'}\n🗓 Удаление: *${expiresAt}*`;

    await ctx.reply(text, {
      parse_mode: 'Markdown',
      ...Markup.inlineKeyboard([[Markup.button.callback('❌ Закрыть', 'close_template_saved')]])
    });
  } catch (error) {
    console.error('Save template error:', error);
    await ctx.reply('❌ Ошибка при сохранении шаблона');
  }
}

bot.action('close_template_saved', async (ctx) => {
  await ctx.answerCbQuery();
  try { await ctx.deleteMessage(); } catch (e) {}
});
