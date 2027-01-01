const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const lastBotMsgId = new Map(); // userId -> id последнего сообщения-интерфейса (для удаления при переходе)
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

/**
 * Отправляет сообщение с reply-клавиатурой, НЕ удаляя предыдущее сообщение
 * (иначе Telegram сбрасывает reply-клавиатуру).
 */
async function replyWithKeyboard(ctx, text, extra = {}) {
  const uid = ctx.from?.id;
  if (!extra.reply_markup) {
    extra.reply_markup = keyboards.mainMenuKeyboard(isAdmin(ctx)).reply_markup;
  }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, extra);
  lastBotMsgId.set(uid, msg.message_id);
  return msg;
}

/**
 * Удаляет предыдущее сообщение-интерфейс (если есть) и запоминает новое.
 * Используется при переходах между разделами, чтобы старый интерфейс исчезал.
 * ВАЖНО: не удаляет сообщение, если оно является единственным с reply-клавиатурой —
 * мы удаляем только предыдущий интерфейс, а новый шлём с клавиатурой сразу.
 */
async function replaceInterface(ctx, text, extra = {}) {
  const uid = ctx.from?.id;
  const prev = lastBotMsgId.get(uid);
  if (prev) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch (e) {}
  }
  if (!extra.reply_markup) {
    extra.reply_markup = keyboards.mainMenuKeyboard(isAdmin(ctx)).reply_markup;
  }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, extra);
  lastBotMsgId.set(uid, msg.message_id);
  return msg;
}

async function getAdminPanelText(username) {
  const [pendingDrafts, activeAuctions, bannedUsers] = await Promise.all([
    AuctionDraft.countDocuments({ status: 'pending_review' }),
    Auction.countDocuments({ status: 'active' }),
    User.countDocuments({ isAuctionBanned: true })
  ]);
  return `👑 Админ-панель\n\nДобро пожаловать, @${username || 'админ'}!\n\n📊 Статистика:\n📝 Ожидают проверки: ${pendingDrafts}\n🟢 Активных аукционов: ${activeAuctions}\n🚫 Заблокированных: ${bannedUsers}\n\nИспользуйте кнопки ниже:`;
}

async function requireUsername(ctx) {
  const username = ctx.from?.username;
  if (username && String(username).trim().length > 0) return true;
  try {
    await ctx.reply(
      '⚠️ *Требуется @username!*\n\nУстановите username в настройках Telegram и нажмите кнопку ещё раз.',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}
  return false;
}

module.exports = {
  lastBotMsgId,
  isAdmin,
  replyWithKeyboard,
  replaceInterface,
  getAdminPanelText,
  requireUsername
};