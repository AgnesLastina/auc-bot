const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const lastBotMsgId = new Map();
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

/**
 * Отправляет сообщение с reply-клавиатурой (mainMenuKeyboard), не удаляя
 * предыдущее сообщение с клавиатурой (иначе Telegram сбрасывает клавиатуру).
 * lastBotMsgId хранит id последнего сообщения с клавиатурой для возможного удаления.
 */
async function replyWithKeyboard(ctx, text, extra = {}) {
  const uid = ctx.from?.id;

  // Не удаляем предыдущее сообщение — это ломает reply-клавиатуру.
  // Вместо этого просто отправляем новое с клавиатурой.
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
      '⚠️ *Требуется @username!*\n\n' +
      'Чтобы создавать аукционы и заказы, установите имя пользователя (username) в настройках Telegram:\n' +
      'Настройки → Имя пользователя (Username) → указать.\n\n' +
      'После этого нажмите кнопку ещё раз.',
      { parse_mode: 'Markdown' }
    );
  } catch (e) {}
  return false;
}

/**
 * Отправляет inline-сообщение, НЕ трогая reply-клавиатуру.
 * Клавиатура остаётся активной, потому что мы не удаляем сообщение с ней.
 */
async function sendInlineKeepingKeyboard(ctx, text, extra = {}) {
  return ctx.reply(text, { parse_mode: 'HTML', ...extra });
}

module.exports = {
  lastBotMsgId,
  isAdmin,
  replyWithKeyboard,
  getAdminPanelText,
  requireUsername,
  sendInlineKeepingKeyboard
};