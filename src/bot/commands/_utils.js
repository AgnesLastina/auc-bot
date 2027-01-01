const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const lastBotMsgId = new Map(); // userId -> id последнего сообщения-экрана
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

function escapeHtml(t) {
  return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Удаляет предыдущий экран и отправляет новый.
 * Навигация — inline-кнопками под сообщением (reply-клавиатуры нет).
 */
async function replaceInterface(ctx, text, extra = {}) {
  const uid = ctx.from?.id;
  const prev = lastBotMsgId.get(uid);
  if (prev) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch (e) {}
  }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
  lastBotMsgId.set(uid, msg.message_id);
  return msg;
}

/**
 * Отправляет сообщение, не удаляя предыдущее (для уведомлений/ответов/ошибок).
 */
async function sendScreen(ctx, text, extra = {}) {
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
  return msg;
}

async function getAdminPanelText(username) {
  const [pendingDrafts, activeAuctions, bannedUsers] = await Promise.all([
    AuctionDraft.countDocuments({ status: 'pending_review' }),
    Auction.countDocuments({ status: 'active' }),
    User.countDocuments({ isAuctionBanned: true })
  ]);
  return `👑 <b>Админ-панель</b>\n\nДобро пожаловать, @${escapeHtml(username || 'админ')}!\n\n📊 <b>Статистика:</b>\n📝 Ожидают проверки: ${pendingDrafts}\n🟢 Активных аукционов: ${activeAuctions}\n🚫 Заблокированных: ${bannedUsers}`;
}

async function requireUsername(ctx) {
  const username = ctx.from?.username;
  if (username && String(username).trim().length > 0) return true;
  try {
    await ctx.reply('⚠️ <b>Требуется @username!</b>\n\nУстановите username в настройках Telegram и нажмите кнопку ещё раз.', { parse_mode: 'HTML' });
  } catch (e) {}
  return false;
}

module.exports = {
  lastBotMsgId,
  isAdmin,
  escapeHtml,
  replaceInterface,
  sendScreen,
  getAdminPanelText,
  requireUsername
};