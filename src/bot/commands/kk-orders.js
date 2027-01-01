const bot = require('../bot');
const { Markup } = require('telegraf');
const kkOrderService = require('../../services/kk-order.service');
const keyboards = require('../keyboards/main');
const kkKb = require('../keyboards/kk');
const config = require('../../config');
const { isAdmin, clearUiMessages, replaceInterface, sendUiInline, requireUsername } = require('./_utils');

const PAGE_SIZE = 5;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmtOrder(o, idx) {
  const who = o.username ? `@${esc(o.username)}` : `ID ${o.userId}`;
  return `${idx}. 🐎 КК конь: <b>${esc(o.percent)}</b>\n   Количество: <b>${o.quantity}</b>\n   Заказчик: ${who} (${o.userId})`;
}

bot.hears('🐎 КК кони', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkScreen = 'main';
  ctx.session.kkDraft = null;
  await clearUiMessages(ctx);
  await replaceInterface(ctx, '🐎 <b>КК кони</b>\n\nВыберите действие:', kkKb.kkMainKeyboard());
});

bot.hears('◀️ Назад', async (ctx, next) => {
  const scr = ctx.session?.kkScreen;
  if (!scr) return next();
  if (scr === 'main') {
    ctx.session.kkScreen = null;
    ctx.session.kkDraft = null;
    await clearUiMessages(ctx);
    await replaceInterface(ctx, '📋 <b>Главное меню</b>', keyboards.mainMenuKeyboard(isAdmin(ctx)));
    return;
  }
  ctx.session.kkDraft = null;
  ctx.session.kkAwaitingQty = false;
  ctx.session.kkScreen = 'main';
  await clearUiMessages(ctx);
  await replaceInterface(ctx, '🐎 <b>КК кони</b>\n\nВыберите действие:', kkKb.kkMainKeyboard());
});

bot.hears('🛒 Купить', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkScreen = 'buy';
  await clearUiMessages(ctx);
  await replaceInterface(ctx, '🛒 <b>Новый заказ на КК коня</b>\n\n1️⃣ Выберите процент\n2️⃣ Укажите количество\n\nПосле заполнения нажмите «✅ Опубликовать».', kkKb.kkPercentKeyboard());
});

bot.action(/^kk_pct_(.+)$/, async (ctx) => {
  const val = decodeURIComponent(ctx.match[1]);
  if (!kkKb.KK_PERCENTS.includes(val)) return ctx.answerCbQuery('❌ Некорректный процент');
  if (!ctx.session?.kkDraft) ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkDraft.percent = val;
  await ctx.answerCbQuery(`Выбрано: ${val}`);
  await renderBuyForm(ctx);
});

bot.action('kk_quantity', async (ctx) => { await ctx.answerCbQuery(); ctx.session.kkAwaitingQty = true; await ctx.reply('🔢 Введите количество коней (целое число от 1):', { reply_markup: { force_reply: true } }); });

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
  const text = '🛒 <b>Новый заказ на КК коня</b>\n\n' + `🐎 КК конь: ${pct}\n🔢 Количество: ${qty}\n👤 Заказчик: ${ctx.from.username ? '@' + esc(ctx.from.username) : 'ID ' + ctx.from.id} (${ctx.from.id})\n\n` + 'После заполнения нажмите «✅ Опубликовать».';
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
    await clearUiMessages(ctx);
    await replaceInterface(ctx, '✅ Заказ опубликован!\n\n🐎 <b>КК кони</b>\n\nВыберите действие:', kkKb.kkMainKeyboard());
  } catch (e) { await ctx.reply('❌ Ошибка при публикации заказа'); }
});

async function renderSellList(ctx, page = 0) {
  ctx.session.kkScreen = 'sell';
  await clearUiMessages(ctx);
  const { items, total } = await kkOrderService.listActive(page, PAGE_SIZE);
  if (!total) return replaceInterface(ctx, '📭 Нет активных заказов на КК коней.', kkKb.kkMainKeyboard());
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
  await sendUiInline(ctx, text, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb });
}

bot.hears('💰 Продать', async (ctx) => { if (!(await requireUsername(ctx))) return; await renderSellList(ctx, 0); });
bot.action(/^kk_sell_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderSellList(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^kk_sell_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderSellList(ctx, parseInt(ctx.match[1], 10) || 0); });

bot.action(/^kk_respond_(\d+)$/, async (ctx) => {
  const gi = parseInt(ctx.match[1], 10);
  const orderId = (ctx.session?.kkSellMap || {})[gi];
  await ctx.answerCbQuery();
  if (!orderId) return ctx.reply('❌ Заказ не найден (нажмите «🔄 Обновить»)');
  try {
    const order = await kkOrderService.getOrder(orderId);
    if (!order || order.status !== 'active') return ctx.reply('❌ Заказ уже неактивен');
    await kkOrderService.markResponded(orderId, ctx.from.id);
    const responderWho = ctx.from.username ? `@${esc(ctx.from.username)}` : `ID ${ctx.from.id}`;
    // Уведомление заказчику
    try { await ctx.telegram.sendMessage(order.userId, `🙋 <b>На ваш заказ отозвались!</b>\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Отозвался: ${responderWho} (${ctx.from.id})`, { parse_mode: 'HTML' }); } catch (e) {}
    // Ответ отозвавшемуся
    await clearUiMessages(ctx);
    await replaceInterface(ctx, `✅ Вы отозвались на заказ.\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Заказчик: ${order.username ? '@' + esc(order.username) : 'ID ' + order.userId} (${order.userId})`, kkKb.kkMainKeyboard());
  } catch (e) { await ctx.reply('❌ Ошибка'); }
});

async function renderMyOrders(ctx, page = 0) {
  ctx.session.kkScreen = 'my';
  await clearUiMessages(ctx);
  const { items, total } = await kkOrderService.listUserOrders(ctx.from.id, page, PAGE_SIZE);
  if (!total) return replaceInterface(ctx, '📭 У вас нет активных заказов на КК коней.', kkKb.kkMainKeyboard());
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
  await sendUiInline(ctx, text, { parse_mode: 'HTML', disable_web_page_preview: true, ...kb });
}

bot.hears('📋 Мои заказы', async (ctx) => { if (!(await requireUsername(ctx))) return; await renderMyOrders(ctx, 0); });
bot.action(/^kk_my_page_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderMyOrders(ctx, parseInt(ctx.match[1], 10) || 0); });
bot.action(/^kk_my_refresh_(\d+)$/, async (ctx) => { await ctx.answerCbQuery(); await renderMyOrders(ctx, parseInt(ctx.match[1], 10) || 0); });

bot.action(/^kk_my_cancel_(\d+)$/, async (ctx) => {
  const gi = parseInt(ctx.match[1], 10);
  const orderId = (ctx.session?.kkMyMap || {})[gi];
  await ctx.answerCbQuery();
  if (!orderId) return ctx.reply('❌ Заказ не найден (нажмите «🔄 Обновить»)');
  try { await kkOrderService.cancelOrder(orderId, ctx.from.id); await renderMyOrders(ctx, ctx.session?.kkMyPage || 0); }
  catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
