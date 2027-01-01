const bot = require('../bot');
const { Markup } = require('telegraf');
const kkOrderService = require('../../services/kk-order.service');
const keyboards = require('../keyboards/main');
const kkKb = require('../keyboards/kk');
const config = require('../../config');
const { lastBotMsgId, isAdmin, replyWithKeyboard, requireUsername, replaceInterface } = require('./_utils');

const PAGE_SIZE = 5;
const kkMainMsgId = new Map();
const kkInlineMsgId = new Map();

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmtOrder(o, idx) {
  const who = o.username ? `@${esc(o.username)}` : `ID ${o.userId}`;
  return `${idx}. 🐎 КК конь: <b>${esc(o.percent)}</b>\n   Количество: <b>${o.quantity}</b>\n   Заказчик: ${who} (${o.userId})`;
}

async function deleteInline(ctx) {
  const uid = ctx.from.id;
  const id = kkInlineMsgId.get(uid);
  if (id) { try { await ctx.telegram.deleteMessage(ctx.chat.id, id); } catch (e) {} kkInlineMsgId.delete(uid); }
}

async function sendInline(ctx, text, extra = {}) {
  await deleteInline(ctx);
  const msg = await ctx.reply(text, { parse_mode: 'HTML', ...extra });
  kkInlineMsgId.set(ctx.from.id, msg.message_id);
  lastBotMsgId.set(ctx.from.id, msg.message_id);
  return msg;
}

async function sendKkMain(ctx, text = '🐎 <b>КК кони</b>\n\nВыберите действие:') {
  const uid = ctx.from.id;
  const prev = kkMainMsgId.get(uid);
  if (prev) { try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch (e) {} }
  const msg = await ctx.reply(text, { parse_mode: 'HTML', ...kkKb.kkMainKeyboard() });
  kkMainMsgId.set(uid, msg.message_id);
  lastBotMsgId.set(uid, msg.message_id);
  return msg;
}

bot.hears('🐎 КК кони', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkScreen = 'main';
  ctx.session.kkDraft = null;
  // удаляем предыдущий интерфейс (например, от «Создать аукцион»)
  await deleteInline(ctx);
  const uid = ctx.from.id;
  const prev = lastBotMsgId.get(uid);
  if (prev) { try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch (e) {} }
  await sendKkMain(ctx);
});

bot.hears('◀️ Назад', async (ctx, next) => {
  const scr = ctx.session?.kkScreen;
  if (!scr) return next();
  if (scr === 'main') {
    ctx.session.kkScreen = null;
    ctx.session.kkDraft = null;
    await deleteInline(ctx);
    const uid = ctx.from.id;
    const prevMain = kkMainMsgId.get(uid);
    if (prevMain) { try { await ctx.telegram.deleteMessage(ctx.chat.id, prevMain); } catch (e) {} kkMainMsgId.delete(uid); }
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
    return;
  }
  ctx.session.kkDraft = null;
  ctx.session.kkAwaitingQty = false;
  ctx.session.kkScreen = 'main';
  await deleteInline(ctx);
  if (!kkMainMsgId.get(ctx.from.id)) await sendKkMain(ctx);
});

bot.hears('🛒 Купить', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkScreen = 'buy';
  if (!kkMainMsgId.get(ctx.from.id)) await sendKkMain(ctx);
  await sendInline(ctx, '🛒 <b>Новый заказ на КК коня</b>\n\n1️⃣ Выберите процент\n2️⃣ Укажите количество\n\nПосле заполнения нажмите «✅ Опубликовать».\nДля выхода нажмите «◀️ Назад» в клавиатуре.', kkKb.kkPercentKeyboard());
});

bot.action(/^kk_pct_(.+)$/, async (ctx) => {
  const val = decodeURIComponent(ctx.match[1]);
  if (!kkKb.KK_PERCENTS.includes(val)) return ctx.answerCbQuery('❌ Некорректный процент');
  if (!ctx.session?.kkDraft) ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkDraft.percent = val;
  await ctx.answerCbQuery(`Выбрано: ${val}`);
  await renderBuyForm(ctx);
});

bot.action('kk_quantity', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.session.kkAwaitingQty = true;
  await ctx.reply('🔢 Введите количество коней (целое число от 1):', { reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.kkAwaitingQty) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
  if (text === '◀️ Назад') return next();
  const n = parseInt(text, 10);
  if (!Number.isInteger(n) || n < 1) { await ctx.reply('❌ Введите целое число от 1'); return; }
  ctx.session.kkAwaitingQty = false;
  if (!ctx.session.kkDraft) ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkDraft.quantity = n;
  try { await ctx.deleteMessage(); } catch (e) {}
  await renderBuyForm(ctx);
});

async function renderBuyForm(ctx) {
  const d = ctx.session?.kkDraft || { percent: null, quantity: null };
  const pct = d.percent ? `<b>${esc(d.percent)}</b>` : '—';
  const qty = d.quantity ? `<b>${d.quantity}</b>` : '—';
  const text = '🛒 <b>Новый заказ на КК коня</b>\n\n' +
    `🐎 КК конь: ${pct}\n🔢 Количество: ${qty}\n👤 Заказчик: ${ctx.from.username ? '@' + esc(ctx.from.username) : 'ID ' + ctx.from.id} (${ctx.from.id})\n\n` +
    'После заполнения нажмите «✅ Опубликовать».\nДля выхода нажмите «◀️ Назад» в клавиатуре.';
  try { await ctx.editMessageText(text, { parse_mode: 'HTML', ...kkKb.kkPercentKeyboard() }); }
  catch (e) { if (!e.message?.includes('message is not modified')) await ctx.reply(text, { parse_mode: 'HTML', ...kkKb.kkPercentKeyboard() }); }
}

bot.action('kk_publish', async (ctx) => {
  if (!(await requireUsername(ctx))) return ctx.answerCbQuery();
  await ctx.answerCbQuery();
  const d = ctx.session?.kkDraft;
  if (!d || !d.percent || !d.quantity) return ctx.reply('❌ Заполните процент и количество');
  try {
    await kkOrderService.createOrder(ctx.from.id, ctx.from.username || null, d.percent, d.quantity);
    ctx.session.kkDraft = null;
    ctx.session.kkScreen = 'main';
    try { await ctx.deleteMessage(); } catch (e) {}
    kkInlineMsgId.delete(ctx.from.id);
    await sendKkMain(ctx, '✅ Заказ опубликован!\n\n🐎 <b>КК кони</b>\n\nВыберите действие:');
  } catch (e) { await ctx.reply('❌ Ошибка при публикации заказа'); }
});

async function renderSellList(ctx, page = 0) {
  ctx.session.kkScreen = 'sell';
  if (!kkMainMsgId.get(ctx.from.id)) await sendKkMain(ctx);
  const { items, total } = await kkOrderService.listActive(page, PAGE_SIZE);
  if (!total) { return sendInline(ctx, '📭 Нет активных заказов на КК коней.\n\nДля выхода нажмите «◀️ Назад» в клавиатуре.'); }
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `💰 <b>Заказы на КК коней</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const buttons = [];
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; });
  ctx.session.kkSellMap = map;
  ctx.session.kkSellPage = safePage;
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; buttons.push([Markup.button.callback(`🙋 Отозваться #${gi}`, `kk_respond_${gi}`)]); });
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Пред.', `kk_sell_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('След. ▶️', `kk_sell_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `kk_sell_refresh_${safePage}`)]);
  text += 'Для выхода нажмите «◀️ Назад» в клавиатуре.';
  const kb = Markup.inlineKeyboard(buttons);
  if (ctx.callbackQuery) {
    try { await ctx.editMessageText(text, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb }); return; }
    catch (e) { if (e.message?.includes('message is not modified')) return; }
  }
  await sendInline(ctx, text, { disable_web_page_preview: true, ...kb });
}

bot.hears('💰 Продать', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  await renderSellList(ctx, 0);
});
bot.action(/^kk_sell_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderSellList(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^kk_sell_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderSellList(ctx, parseInt(ctx.match[1], 10) || 0); });

async function sendRespondMessage(ctx, order, responderId, responderUsername) {
  const responderWho = responderUsername ? `@${esc(responderUsername)}` : `ID ${responderId}`;
  try {
    const customerText = `🙋 <b>На ваш заказ отозвались!</b>\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Отозвался: ${responderWho} (${responderId})`;
    const rows = responderUsername ? [[Markup.button.url('👤 Профиль', `tg://user?id=${responderId}`)], [Markup.button.url('💬 Написать', `tg://openmessage?user_id=${responderId}`)]] : [];
    try { await ctx.telegram.sendMessage(order.userId, customerText, { parse_mode: 'HTML', ...(rows.length ? Markup.inlineKeyboard(rows) : {}) }); } catch (e) {}
  } catch (e) {}
  const who = order.username ? `@${esc(order.username)}` : `ID ${order.userId}`;
  const baseText = `✅ <b>Вы отозвались на заказ</b>\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Заказчик: ${who} (${order.userId})`;
  const linkRows = order.username ? [[Markup.button.url('👤 Профиль заказчика', `tg://user?id=${order.userId}`)], [Markup.button.url('💬 Написать заказчику', `tg://openmessage?user_id=${order.userId}`)]] : [];
  try { await ctx.reply(baseText, { parse_mode: 'HTML', ...Markup.inlineKeyboard(linkRows) }); }
  catch (e) {
    await ctx.reply(baseText + `\n\n⚠️ У заказчика скрыт профиль/нет username — напишите ему по ID <code>${order.userId}</code>.`, { parse_mode: 'HTML' });
  }
}

bot.action(/^kk_respond_(\d+)$/, async (ctx) => {
  const gi = parseInt(ctx.match[1], 10);
  const orderId = (ctx.session?.kkSellMap || {})[gi];
  await ctx.answerCbQuery();
  if (!orderId) return ctx.reply('❌ Заказ не найден (список устарел, нажмите «🔄 Обновить»)');
  try {
    const order = await kkOrderService.getOrder(orderId);
    if (!order || order.status !== 'active') return ctx.reply('❌ Заказ уже неактивен');
    await kkOrderService.markResponded(orderId, ctx.from.id);
    await sendRespondMessage(ctx, order, ctx.from.id, ctx.from.username);
  } catch (e) { await ctx.reply('❌ Ошибка'); }
});

async function renderMyOrders(ctx, page = 0) {
  ctx.session.kkScreen = 'my';
  if (!kkMainMsgId.get(ctx.from.id)) await sendKkMain(ctx);
  const { items, total } = await kkOrderService.listUserOrders(ctx.from.id, page, PAGE_SIZE);
  if (!total) { return sendInline(ctx, '📭 У вас нет активных заказов на КК коней.\n\nДля выхода нажмите «◀️ Назад» в клавиатуре.'); }
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `📋 <b>Мои заказы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const buttons = [];
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; });
  ctx.session.kkMyMap = map;
  ctx.session.kkMyPage = safePage;
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; buttons.push([Markup.button.callback(`❌ Отменить #${gi}`, `kk_my_cancel_${gi}`)]); });
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Пред.', `kk_my_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('След. ▶️', `kk_my_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `kk_my_refresh_${safePage}`)]);
  text += 'Для выхода нажмите «◀️ Назад» в клавиатуре.';
  const kb = Markup.inlineKeyboard(buttons);
  if (ctx.callbackQuery) {
    try { await ctx.editMessageText(text, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb }); return; }
    catch (e) { if (e.message?.includes('message is not modified')) return; }
  }
  await sendInline(ctx, text, { disable_web_page_preview: true, ...kb });
}

bot.hears('📋 Мои заказы', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  await renderMyOrders(ctx, 0);
});
bot.action(/^kk_my_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderMyOrders(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^kk_my_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderMyOrders(ctx, parseInt(ctx.match[1], 10) || 0); });

bot.action(/^kk_my_cancel_(\d+)$/, async (ctx) => {
  const gi = parseInt(ctx.match[1], 10);
  const orderId = (ctx.session?.kkMyMap || {})[gi];
  await ctx.answerCbQuery();
  if (!orderId) return ctx.reply('❌ Заказ не найден (список устарел, нажмите «🔄 Обновить»)');
  try { await kkOrderService.cancelOrder(orderId, ctx.from.id); await renderMyOrders(ctx, ctx.session?.kkMyPage || 0); }
  catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
