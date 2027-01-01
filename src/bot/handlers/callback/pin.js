const bot = require('../../bot');
const stateManager = require('../../../fsm/state.manager');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const pinService = require('../../../services/pin.service');
const { Markup } = require('telegraf');
const moment = require('moment');

const DAY_MS = 24 * 60 * 60 * 1000;

bot.action('action_pin', async (ctx) => {
  await ctx.answerCbQuery();
  const s = stateManager.getState(ctx);
  if (!s?.draftId) return ctx.reply('❌ Черновик не найден');
  const d = await AuctionDraft.findById(s.draftId);
  if (!d) return ctx.reply('❌ Черновик не найден');

  const user = await User.findOne({ telegramId: ctx.from.id });
  const pinDays = user?.pinDays || 0;
  if (pinDays < 1) {
    return ctx.reply('❌ У вас нет закрепов. Купите в профиле → 🛒 Магазин.');
  }

  const endDate = d.data?.endDate ? new Date(d.data.endDate) : null;
  if (!endDate) return ctx.reply('❌ Сначала укажите дату окончания аукциона (📅 Конец аукциона).');

  const durationDays = Math.max(1, Math.ceil((endDate.getTime() - Date.now()) / DAY_MS));
  const maxDays = Math.min(pinDays, durationDays);

  if (durationDays < 1) {
    return ctx.reply('❌ Дата окончания уже прошла. Укажите новую дату.');
  }

  // Проверка занятого канала
  const current = await pinService.getCurrentPinned();
  let busyNote = '';
  if (current && current.pinUntil) {
    busyNote = `\n⚠️ Сейчас канал занят закрепом до <b>${moment(current.pinUntil).format('DD.MM.YYYY HH:mm')} (МСК)</b>. Ваш аукцион будет закреплён после освобождения.`;
  }

  ctx.session.awaitingPinDays = { draftId: d._id, maxDays };
  await ctx.reply(
    `📌 <b>Закреп аукциона</b>\n\n` +
    `У вас: <b>${pinDays} дн.</b> закрепа.\n` +
    `Длительность аукциона: <b>${durationDays} дн.</b>\n` +
    `Можно потратить: <b>${maxDays} дн.</b>` +
    busyNote +
    `\n\nВведите количество дней закрепа (1–${maxDays}):`,
    { parse_mode: 'HTML', reply_markup: { force_reply: true } }
  );
});

bot.on('text', async (ctx, next) => {
  const pending = ctx.session?.awaitingPinDays;
  if (!pending) return next();

  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();

  const n = parseInt(text, 10);
  if (!Number.isInteger(n) || n < 1) {
    await ctx.reply('❌ Введите целое число от 1');
    return;
  }

  if (n > pending.maxDays) {
    await ctx.reply(`❌ Нельзя закрепить на ${n} дн.: максимум ${pending.maxDays} дн. (учитывая длительность аукциона и ваш баланс).`);
    return;
  }

  delete ctx.session.awaitingPinDays;

  const d = await AuctionDraft.findById(pending.draftId);
  if (!d) return ctx.reply('❌ Черновик не найден');

  d.data.pinRequested = true;
  d.data.pinDays = n;
  await d.save();

  try { await ctx.deleteMessage(); } catch (e) {}

  const current = await pinService.getCurrentPinned();
  let extra = '';
  if (current && current.pinUntil) {
    extra = `\n\n⚠️ Канал сейчас занят до ${moment(current.pinUntil).format('DD.MM.YYYY HH:mm')} (МСК). Ваш аукцион будет закреплён автоматически после освобождения.`;
  }

  await ctx.reply(
    `✅ Закреп запланирован: <b>${n} дн.</b>\nДни будут списаны с вашего баланса при публикации аукциона.${extra}`,
    { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('◀️ К анкете', 'action_pin_back')]]) }
  );
});

bot.action('action_pin_back', async (ctx) => {
  await ctx.answerCbQuery();
  try { await ctx.deleteMessage(); } catch (e) {}
});