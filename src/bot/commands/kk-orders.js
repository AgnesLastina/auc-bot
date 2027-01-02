const bot = require('../bot');
const { Markup } = require('telegraf');
const kkOrderService = require('../../services/kk-order.service');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { isAdmin, replaceInterface, requireUsername } = require('./_utils');

const PAGE_SIZE = 5;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function fmtOrder(o, idx) {
  const who = o.username ? `@${esc(o.username)}` : `ID ${o.userId}`;
  return `${idx}. 🐎 КК конь: <b>${esc(o.percent)}</b>\n   Количество: <b>${o.quantity}</b>\n   Заказчик: ${who} (${o.userId})`;
}

const PERCENT_MAP = {
  'gt73': '>73%', '73': '73%', '78': '78%', '82': '82%', '86': '86%', 'gt86': '>86%'
};
const PERCENT_REVERSE = Object.fromEntries(Object.entries(PERCENT_MAP).map(([k, v]) => [v, k]));

const kkMainInline = () => Markup.inlineKeyboard([
  [Markup.button.callback('🛒 Купить', 'kk_buy'), Markup.button.callback('💰 Продать', 'kk_sell')],
  [Markup.button.callback('📋 Мои заказы', 'kk_my')],
  [Markup.button.callback('◀️ В главное меню', 'nav_main')]
]);

async function showKkMain(ctx) {
  ctx.session.kkScreen = 'main';
  ctx.session.kkDraft = null;
  await replaceInterface(ctx, '🐎 <b>КК кони</b>\n\nВыберите действие:', { ...kkMainInline() });
}

bot.action('kk_buy', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;
  ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkScreen = 'buy';
  await renderBuyForm(ctx);
});

bot.action('kk_sell', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;
  await renderSellList(ctx, 0);
});

bot.action('kk_my', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;
  await renderMyOrders(ctx, 0);
});

async function renderBuyForm(ctx) {
  const d = ctx.session?.kkDraft || { percent: null, quantity: null };
  const pct = d.percent ? `<b>${esc(d.percent)}</b>` : '—';
  const qty = d.quantity ? `<b>${d.quantity}</b>` : '—';
  const text =
    '🛒 <b>Новый заказ на КК коня</b>\n\n' +
    `🐎 КК конь: ${pct}\n🔢 Количество: ${qty}\n👤 Заказчик: ${ctx.from.username ? '@' + esc(ctx.from.username) : 'ID ' + ctx.from.id} (${ctx.from.id})\n\n` +
    'Выберите процент и количество, затем «✅ Опубликовать».';

  const buttons = [
    [Markup.button.callback('>73%', 'kk_pct_gt73'), Markup.button.callback('73%', 'kk_pct_73'), Markup.button.callback('78%', 'kk_pct_78')],
    [Markup.button.callback('82%', 'kk_pct_82'), Markup.button.callback('86%', 'kk_pct_86'), Markup.button.callback('>86%', 'kk_pct_gt86')],
    [Markup.button.callback('🔢 Количество', 'kk_quantity'), Markup.button.callback('✅ Опубликовать', 'kk_publish')],
    [Markup.button.callback('◀️ Назад', 'kk_back_main')]
  ];

  if (ctx.callbackQuery) {
    try { await ctx.editMessageText(text, { parse_mode: 'HTML', ...Markup.inlineKeyboard(buttons) }); return; }
    catch (e) { if (e.message?.includes('message is not modified')) return; }
  }
  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
}

// ✅ Без decodeURIComponent — код в callback, карта в PERCENT_MAP
bot.action(/^kk_pct_(gt73|73|78|82|86|gt86)$/, async (ctx) => {
  const key = ctx.match[1];
  const val = PERCENT_MAP[key];
  if (!val) return ctx.answerCbQuery('❌ Некорректный процент');
  if (!ctx.session?.kkDraft) ctx.session.kkDraft = { percent: null, quantity: null };
  ctx.session.kkDraft.percent = val;
  await ctx.answerCbQuery(`Выбрано: ${val}`);
  await renderBuyForm(ctx);
});

bot.action('kk_quantity', async (ctx) => {
  await ctx.answerCbQuery();
  ctx.session.kkAwaitingQty = true;
  const msg = await ctx.reply('🔢 Введите количество коней (целое число от 1):', { reply_markup: { force_reply: true } });
  ctx.session.kkQtyMsgId = msg.message_id;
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
  if (ctx.session.kkQtyMsgId) { try { await ctx.telegram.deleteMessage(ctx.chat.id, ctx.session.kkQtyMsgId); } catch (e) {} delete ctx.session.kkQtyMsgId; }
  await renderBuyForm(ctx);
});

bot.action('kk_publish', async (ctx) => {
  await ctx.answerCbQuery();
  if (!(await requireUsername(ctx))) return;
  const d = ctx.session?.kkDraft;
  if (!d || !d.percent || !d.quantity) return ctx.reply('❌ Заполните процент и количество');
  try {
    await kkOrderService.createOrder(ctx.from.id, ctx.from.username || null, d.percent, d.quantity);
    ctx.session.kkDraft = null;
    ctx.session.kkScreen = 'main';
    await replaceInterface(ctx, '✅ Заказ опубликован!\n\n🐎 <b>КК кони</b>\n\nВыберите действие:', { ...kkMainInline() });
  } catch (e) { await ctx.reply('❌ Ошибка при публикации заказа'); }
});

bot.action('kk_back_main', async (ctx) => { await ctx.answerCbQuery(); await showKkMain(ctx); });

async function renderSellList(ctx, page = 0) {
  ctx.session.kkScreen = 'sell';
  const { items, total } = await kkOrderService.listActive(page, PAGE_SIZE);
  if (!total) return replaceInterface(ctx, '📭 Нет активных заказов на КК коней.', { ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'kk_back_main')]]) });
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `💰 <b>Заказы на КК коней</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const buttons = [];
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; buttons.push([Markup.button.callback(`🙋 Отозваться #${gi}`, `kk_respond_${gi}`)]); });
  ctx.session.kkSellMap = map;
  ctx.session.kkSellPage = safePage;
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `kk_sell_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `kk_sell_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `kk_sell_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('◀️ Назад', 'kk_back_main')]);
  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
}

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
    try { await ctx.telegram.sendMessage(order.userId, `🙋 <b>На ваш заказ отозвались!</b>\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Отозвался: ${responderWho} (${ctx.from.id})`, { parse_mode: 'HTML' }); } catch (e) {}
    await replaceInterface(ctx, `✅ <b>Вы отозвались на заказ</b>\n\n🐎 КК конь: <b>${esc(order.percent)}</b>\n🔢 Количество: <b>${order.quantity}</b>\n👤 Заказчик: ${order.username ? '@' + esc(order.username) : 'ID ' + order.userId} (${order.userId})`, { ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', `kk_sell_page_${ctx.session?.kkSellPage || 0}`)]]) });
  } catch (e) { await ctx.reply('❌ Ошибка'); }
});

async function renderMyOrders(ctx, page = 0) {
  ctx.session.kkScreen = 'my';
  const { items, total } = await kkOrderService.listUserOrders(ctx.from.id, page, PAGE_SIZE);
  if (!total) return replaceInterface(ctx, '📭 У вас нет активных заказов на КК коней.', { ...Markup.inlineKeyboard([[Markup.button.callback('◀️ Назад', 'kk_back_main')]]) });
  const maxPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);
  const safePage = Math.min(Math.max(0, page), maxPage);
  let text = `📋 <b>Мои заказы</b> (стр. ${safePage + 1}/${maxPage + 1})\n\n`;
  const buttons = [];
  const map = {};
  items.forEach((o, i) => { const gi = safePage * PAGE_SIZE + i + 1; map[gi] = o._id.toString(); text += fmtOrder(o, gi) + '\n\n'; buttons.push([Markup.button.callback(`❌ Отменить #${gi}`, `kk_my_cancel_${gi}`)]); });
  ctx.session.kkMyMap = map;
  ctx.session.kkMyPage = safePage;
  const nav = [];
  if (safePage > 0) nav.push(Markup.button.callback('◀️ Назад', `kk_my_page_${safePage - 1}`));
  if (safePage < maxPage) nav.push(Markup.button.callback('Вперёд ▶️', `kk_my_page_${safePage + 1}`));
  if (nav.length) buttons.push(nav);
  buttons.push([Markup.button.callback('🔄 Обновить', `kk_my_refresh_${safePage}`)]);
  buttons.push([Markup.button.callback('◀️ Назад', 'kk_back_main')]);
  await replaceInterface(ctx, text, { ...Markup.inlineKeyboard(buttons) });
}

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

module.exports = { showKkMain };
