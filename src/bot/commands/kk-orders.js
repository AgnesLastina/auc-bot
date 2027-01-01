const bot = require('../bot');
const { Markup } = require('telegraf');
const kkOrderService = require('../../services/kk-order.service');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { isAdmin, renderScreen, requireUsername } = require('./_utils');

const PAGE_SIZE = 5;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmtOrder(o, idx) {
  const who = o.username ? `@${esc(o.username)}` : `ID ${o.userId}`;
  return `${idx}. 🐎 КК конь: <b>${esc(o.percent)}</b>\n   Количество: <b>${o.quantity}</b>\n   Заказчик: ${who} (${o.userId})`;
}

const kkMainKeyboard = () => Markup.keyboard([
  ['🛒 Купить', '💰 Продать'],
  ['📋 Мои заказы'],
  ['◀️ Назад']
]).resize();

const kkBuyKeyboard = () => Markup.keyboard([
  ['>73%', '73%', '78%'],
  ['82%', '86%', '>86%'],
  ['🔢 Количество', '✅ Опубликовать'],
  ['◀️ Назад']
]).resize();

bot.hears('🐎 КК кони', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkScreen = 'main';
  ctx.session.kkDraft = null;
  await renderScreen(ctx, '🐎 <b>КК кони</b>\n\nВыберите действие:', kkMainKeyboard());
});

bot.hears('◀️ Назад', async (ctx, next) => {
  const scr = ctx.session?.kkScreen;
  if (!scr) return next();
  if (scr === 'main') {
    ctx.session.kkScreen = null;
    ctx.session.kkDraft = null;
    await renderScreen(ctx, '📋 <b>Главное меню</b>', keyboards.mainMenuKeyboard(isAdmin(ctx)));
    return;
  }
  ctx.session.kkDraft = null;
  ctx.session.kkAwaitingQty = false;
  ctx.session.kkScreen = 'main';
  await renderScreen(ctx, '🐎 <b>КК кони</b>\n\nВыберите действие:', kkMainKeyboard());
});

// Купить
bot.hears('🛒 Купить', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkScreen = 'buy';
  await renderScreen(ctx, '🛒 <b>Новый заказ на КК коня</b>\n\n1️⃣ Выберите процент\n2️⃣ Укажите количество\n\nПосле — «✅ Опубликовать».', kkBuyKeyboard());
});

// Проценты
['>73%', '73%', '78%', '82%', '86%', '>86%'].forEach(p => {
  bot.hears(p, async (ctx) => {
    if (ctx.session?.kkScreen !== 'buy') return;
    if (!ctx.session.kkDraft) ctx.session.kkDraft = { percent: null, quantity: null };
    ctx.session.kkDraft.percent = p;
    await renderBuyForm(ctx);
  });
});

bot.hears('🔢 Количество', async (ctx) => {
  if (ctx.session?.kkScreen !== 'buy') return;
  ctx.session.kkAwaitingQty = true;
  await ctx.reply('🔢 Введите количество коней (целое число от 1):', { reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.kkAwaitingQty) return next();
  const text = ctx.message?.text?.trim();
  if (!text || text.startsWith('/')) return next();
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
    'После заполнения — «✅ Опубликовать».';
  await renderScreen(ctx, text, kkBuyKeyboard());
}

bot.hears('✅ Опубликовать', async (ctx) => {
  if (ctx.session?.kkScreen !== 'buy') return;
  const d = ctx.session?.kkDraft;
  if (!d || !d.percent || !d.quantity) return ctx.reply('❌ Заполните процент и количество');
  try {
    await kkOrderService.createOrder(ctx.from.id, ctx.from.username || null, d.percent, d.quantity);
    ctx.session.kkDraft = null;
    ctx.session.kkScreen = 'main';
    await renderScreen(ctx, '✅ Заказ опубликован!\n\n🐎 <b>КК кони</b>\n\nВыберите действие:', kkMainKeyboard());
  } catch (e) { await ctx.reply('❌ Ошибка при публикации'); }
});

// Продать
bot.hears('💰 Продать', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  await renderSellList(ctx, 0);
});

async function renderSellList(ctx, page = 0) {
  ctx.session.kkScreen = 'sell';
  const { items, total } = await kkOrderService.listActive(page, PAGE_SIZE);
  if (!total) return renderScreen(ctx, '📭 Нет активных заказов.', kkMainKeyboard());
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `💰 <b>Заказы на КК коней</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; });
  ctx.session.kkSellMap = map;
  ctx.session.kkSellPage = safePage;
  const kb = Markup.keyboard([
    ['🙋 Отозваться'],
    ['◀️ Пред.', 'След. ▶️'],
    ['◀️ Назад']
  ]).resize();
  ctx.session.kkSellIndex = null;
  await renderScreen(ctx, text + 'Выберите номер (нажмите «🙋 Отозваться» и введите номер).', kb);
}

bot.hears('◀️ Пред.', async (ctx) => { if (ctx.session?.kkScreen !== 'sell') return; await renderSellList(ctx, Math.max(0, (ctx.session.kkSellPage || 0) - 1)); });
bot.hears('След. ▶️', async (ctx) => { if (ctx.session?.kkScreen !== 'sell') return; await renderSellList(ctx, (ctx.session.kkSellPage || 0) + 1); });

bot.hears('🙋 Отозваться', async (ctx) => {
  if (ctx.session?.kkScreen !== 'sell') return;
  ctx.session.kkAwaitingRespondIdx = true;
  await ctx.reply('Введите номер заказа из списка:', { reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.kkAwaitingRespondIdx) return next();
  const n = parseInt(ctx.message?.text?.trim(), 10);
  if (!Number.isInteger(n)) { await ctx.reply('❌ Введите номер'); return; }
  ctx.session.kkAwaitingRespondIdx = false;
  try { await ctx.deleteMessage(); } catch (e) {}
  const orderId = (ctx.session.kkSellMap || {})[n];
  if (!orderId) return ctx.reply('❌ Номер не найден');
  const order = await kkOrderService.getOrder(orderId);
  if (!order || order.status !== 'active') return ctx.reply('❌ Заказ неактивен');
  await kkOrderService.markResponded(orderId, ctx.from.id);

  const who = order.username ? `@${esc(order.username)}` : `ID ${order.userId}`;
  await renderScreen(ctx,
    `✅ Вы отозвались!\n\n🐎 КК: <b>${esc(order.percent)}</b>\n🔢 Кол-во: <b>${order.quantity}</b>\n👤 Заказчик: ${who} (${order.userId})`,
    kkMainKeyboard()
  );

  // уведомить заказчика
  try {
    const customerText = `🙋 <b>На ваш заказ отозвались!</b>\n\n🐎 КК: <b>${esc(order.percent)}</b>\n🔢 Кол-во: <b>${order.quantity}</b>\n👤 Отозвался: ${ctx.from.username ? '@' + esc(ctx.from.username) : 'ID ' + ctx.from.id}`;
    await ctx.telegram.sendMessage(order.userId, customerText, { parse_mode: 'HTML' });
  } catch (e) {}
});

// Мои заказы
bot.hears('📋 Мои заказы', async (ctx) => {
  if (!(await requireUsername(ctx))) return;
  await renderMyOrders(ctx, 0);
});

async function renderMyOrders(ctx, page = 0) {
  ctx.session.kkScreen = 'my';
  const { items, total } = await kkOrderService.listUserOrders(ctx.from.id, page, PAGE_SIZE);
  if (!total) return renderScreen(ctx, '📭 У вас нет активных заказов.', kkMainKeyboard());
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `📋 <b>Мои заказы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; });
  ctx.session.kkMyMap = map;
  ctx.session.kkMyPage = safePage;
  const kb = Markup.keyboard([
    ['❌ Отменить'],
    ['◀️ Пред.', 'След. ▶️'],
    ['◀️ Назад']
  ]).resize();
  await renderScreen(ctx, text + 'Нажмите «❌ Отменить» и введите номер.', kb);
}

bot.hears('◀️ Пред.', async (ctx) => { if (ctx.session?.kkScreen !== 'my') return; await renderMyOrders(ctx, Math.max(0, (ctx.session.kkMyPage || 0) - 1)); });
bot.hears('След. ▶️', async (ctx) => { if (ctx.session?.kkScreen !== 'my') return; await renderMyOrders(ctx, (ctx.session.kkMyPage || 0) + 1); });

bot.hears('❌ Отменить', async (ctx) => {
  if (ctx.session?.kkScreen !== 'my') return;
  ctx.session.kkAwaitingCancelIdx = true;
  await ctx.reply('Введите номер заказа:', { reply_markup: { force_reply: true } });
});

bot.on('text', async (ctx, next) => {
  if (!ctx.session?.kkAwaitingCancelIdx) return next();
  const n = parseInt(ctx.message?.text?.trim(), 10);
  if (!Number.isInteger(n)) { await ctx.reply('❌ Введите номер'); return; }
  ctx.session.kkAwaitingCancelIdx = false;
  try { await ctx.deleteMessage(); } catch (e) {}
  const orderId = (ctx.session.kkMyMap || {})[n];
  if (!orderId) return ctx.reply('❌ Номер не найден');
  try {
    await kkOrderService.cancelOrder(orderId, ctx.from.id);
    await renderMyOrders(ctx, ctx.session.kkMyPage || 0);
  } catch (e) { await ctx.reply('❌ ' + e.message); }
});

module.exports = {};
