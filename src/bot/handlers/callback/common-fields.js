// src/bot/handlers/callback/common-fields.js
const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const keyboards = require('../../keyboards/main');
const { updateDraftField } = require('../draft.handler');
const { deleteAndAnswer } = require('../../../utils/telegram-helpers');
const { Markup } = require('telegraf');
const moment = require('moment');

const safeDeleteCurrentMessage = async (ctx) => {
  try { await ctx.deleteMessage(); } catch (e) {}
};

bot.action('edit_currency', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'currency'); const msg = await ctx.reply('Выберите валюту:', keyboards.currencyKeyboard()); stateManager.addTempMessage(ctx, msg.message_id); });

// ✅ Гривны/Тенге
bot.action(/^currency_(rub|hl|cos|da|uah|kzt)$/, async (ctx) => {
  const map = { rub: 'Рубли', hl: 'Серебро [HL]', cos: 'Грибы [CoS]', da: 'Коины [DA]', uah: 'Гривны', kzt: 'Тенге' };
  const s = stateManager.getState(ctx);
  deleteAndAnswer(ctx).catch(() => {});
  await updateDraftField(ctx, s.draftId, { currency: map[ctx.match[1]] });
});

bot.action('edit_start_price', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'startPrice', { validator: 'price' }); const msg = await ctx.reply('Введите стартовую цену:', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_min_step', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'minStep', { validator: 'price' }); const msg = await ctx.reply('Введите мин. шаг:', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_autobuyout', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'autoBuyout', { step: 'autoBuyout' }); const msg = await ctx.reply('Добавить автовыкуп?', keyboards.yesNoKeyboard('autobuyout')); stateManager.addTempMessage(ctx, msg.message_id); });

bot.action('edit_end_date', async (ctx) => {
  await ctx.answerCbQuery();
  const now = moment().utcOffset(3);
  const today = now.format('DD.MM.YYYY'), tomorrow = now.clone().add(1, 'day').format('DD.MM.YYYY'), dayAfter = now.clone().add(2, 'day').format('DD.MM.YYYY'), week1 = now.clone().add(7, 'day').format('DD.MM.YYYY');
  const msg = await ctx.reply('📅 Выберите дату окончания:\n\nМаксимум — 7 дней.\nИли введите вручную: ДД.ММ.ГГГГ ЧЧ:ММ', { parse_mode: 'Markdown', ...Markup.inlineKeyboard([
    [Markup.button.callback(`📅 Сегодня (${today})`, 'enddate_today')],
    [Markup.button.callback(`📅 Завтра (${tomorrow})`, 'enddate_tomorrow')],
    [Markup.button.callback(`📅 Послезавтра (${dayAfter})`, 'enddate_dayafter')],
    [Markup.button.callback(`📅 Через 7 дней (${week1})`, 'enddate_week1')],
    [Markup.button.callback('⏰ Вручную', 'enddate_manual')],
    [Markup.button.callback('◀️ Назад', 'cancel_edit')]
  ])});
  stateManager.addTempMessage(ctx, msg.message_id);
});

async function setEndDate(ctx, date, time = '23:59') {
  const s = stateManager.getState(ctx);
  const ds = `${date} ${time}`;
  const [dp, tp] = ds.split(' ');
  const [d, m, y] = dp.split('.');
  const [h, min] = tp.split(':');
  const ed = moment(`${y}-${m}-${d} ${h}:${min}`, 'YYYY-MM-DD HH:mm').utcOffset(3, true).toDate();

  // ✅ Максимум 7 дней
  const maxEnd = moment().utcOffset(3).add(7, 'days').toDate();
  if (ed.getTime() > maxEnd.getTime()) {
    const msg = await ctx.reply('❌ Аукцион не может длиться дольше 7 дней!');
    stateManager.addTempMessage(ctx, msg.message_id);
    return;
  }

  await updateDraftField(ctx, s.draftId, { endDate: ed, endDateFormatted: ds });
  await safeDeleteCurrentMessage(ctx);
}

bot.action('enddate_today', async (ctx) => { await ctx.answerCbQuery(); await setEndDate(ctx, moment().utcOffset(3).format('DD.MM.YYYY')); });
bot.action('enddate_tomorrow', async (ctx) => { await ctx.answerCbQuery(); await setEndDate(ctx, moment().utcOffset(3).add(1, 'day').format('DD.MM.YYYY')); });
bot.action('enddate_dayafter', async (ctx) => { await ctx.answerCbQuery(); await setEndDate(ctx, moment().utcOffset(3).add(2, 'day').format('DD.MM.YYYY')); });
bot.action('enddate_week1', async (ctx) => { await ctx.answerCbQuery(); await setEndDate(ctx, moment().utcOffset(3).add(7, 'day').format('DD.MM.YYYY')); });
bot.action('enddate_manual', async (ctx) => { await ctx.answerCbQuery(); await safeDeleteCurrentMessage(ctx); stateManager.setAwaitingInput(ctx, 'endDate', { validator: 'endDate' }); const msg = await ctx.reply('Введите дату (ДД.ММ.ГГГГ ЧЧ:ММ):', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]])); stateManager.addTempMessage(ctx, msg.message_id); });

bot.action('edit_early_end', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'earlyEnd'); const msg = await ctx.reply('Досрочное окончание?', keyboards.yesNoKeyboard('earlyend')); stateManager.addTempMessage(ctx, msg.message_id); });
bot.action('edit_reserve', async (ctx) => { await ctx.answerCbQuery(); stateManager.setAwaitingInput(ctx, 'reserve', { step: 'reserve' }); const msg = await ctx.reply('Указать бронь?', keyboards.yesNoKeyboard('reserve')); stateManager.addTempMessage(ctx, msg.message_id); });

bot.action(/^autobuyout_(yes|no)$/, async (ctx) => {
  const y = ctx.match[1] === 'yes';
  const s = stateManager.getState(ctx);
  await ctx.answerCbQuery();
  if (y) {
    stateManager.setAwaitingInput(ctx, 'autoBuyoutPrice', { validator: 'price' });
    await ctx.editMessageText('Введите сумму:', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]]));
  } else {
    await updateDraftField(ctx, s.draftId, { autoBuyout: 'нет', autoBuyoutPrice: null });
    await safeDeleteCurrentMessage(ctx);
  }
});
bot.action(/^earlyend_(yes|no)$/, async (ctx) => { deleteAndAnswer(ctx).catch(() => {}); await updateDraftField(ctx, stateManager.getState(ctx).draftId, { earlyEnd: ctx.match[1] === 'yes' ? 'да' : 'нет' }); });
bot.action(/^reserve_(yes|no)$/, async (ctx) => {
  const y = ctx.match[1] === 'yes';
  const s = stateManager.getState(ctx);
  await ctx.answerCbQuery();
  if (y) {
    stateManager.setAwaitingInput(ctx, 'reserveDays', { validator: 'reserveDays' });
    await ctx.editMessageText('Введите срок брони (1-365):', Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'cancel_edit')]]));
  } else {
    await updateDraftField(ctx, s.draftId, { reserve: 'нет', reserveDays: null });
    await safeDeleteCurrentMessage(ctx);
  }
});

['fertility', 'gender', 'elder', 'currency', 'autobuyout', 'earlyend', 'reserve'].forEach(p => { bot.action(`${p}_back`, async (ctx) => { await ctx.answerCbQuery(); stateManager.clearAwaitingInput(ctx); await safeDeleteCurrentMessage(ctx); }); });
