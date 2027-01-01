const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const lastBotMsgId = new Map();
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

function escapeHtml(t) {
  return String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function replaceInterface(ctx, text, extra = {}) {
  const uid = ctx.from?.id;
  const prev = lastBotMsgId.get(uid);
  if (prev) { try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch (e) {} }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
  lastBotMsgId.set(uid, msg.message_id);
  return msg;
}

async function sendScreen(ctx, text, extra = {}) {
  return ctx.telegram.sendMessage(ctx.chat.id, text, {
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...extra
  });
}

// ✅ Принудительно убирает старую reply-клавиатуру у пользователя (один раз)
async function removeReplyKeyboard(ctx) {
  if (!ctx.from?.id) return;
  if (ctx.session?.replyKeyboardRemoved) return;
  try {
    const msg = await ctx.telegram.sendMessage(ctx.chat.id, '⌨️ Клавиатура обновлена.', {
      reply_markup: { remove_keyboard: true }
    });
    ctx.session.replyKeyboardRemoved = true;
    setTimeout(async () => { try { await ctx.telegram.deleteMessage(ctx.chat.id, msg.message_id); } catch (e) {} }, 1500);
  } catch (e) {}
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
  removeReplyKeyboard,
  getAdminPanelText,
  requireUsername
};