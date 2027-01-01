const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const anchorMsgId = new Map(); // userId -> message_id единственного «якорного» сообщения
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

/**
 * Рендерит экран в личке: редактирует якорное сообщение (или отправляет новое, если его нет).
 * Всегда передаёт reply-клавиатуру — она не пропадает.
 */
async function renderScreen(ctx, text, replyKeyboard, extra = {}) {
  const uid = ctx.from?.id;
  const prevId = anchorMsgId.get(uid);

  const opts = {
    parse_mode: extra.parse_mode || 'HTML',
    disable_web_page_preview: extra.disable_web_page_preview !== undefined ? extra.disable_web_page_preview : true,
    ...(replyKeyboard ? { reply_markup: replyKeyboard.reply_markup } : {})
  };

  if (prevId) {
    try {
      await ctx.telegram.editMessageText(ctx.chat.id, prevId, null, text, opts);
      return;
    } catch (e) {
      const msg = e?.message || '';
      if (msg.includes('message is not modified')) return;
      // Сообщение могло быть удалено/стать фото — отправим новое
    }
  }

  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, opts);
  anchorMsgId.set(uid, msg.message_id);
  return msg;
}

// Для экранов с фото (анкета/фото параметров) — редактируем caption или шлём новое
async function renderPhotoScreen(ctx, photo, caption, replyKeyboard, extra = {}) {
  const uid = ctx.from?.id;
  const prevId = anchorMsgId.get(uid);
  const opts = {
    parse_mode: extra.parse_mode || 'HTML',
    ...(replyKeyboard ? { reply_markup: replyKeyboard.reply_markup } : {})
  };
  if (prevId) {
    try {
      await ctx.telegram.editMessageCaption(ctx.chat.id, prevId, null, caption, opts);
      return;
    } catch (e) {
      const msg = e?.message || '';
      if (msg.includes('message is not modified')) return;
    }
  }
  const m = await ctx.telegram.sendPhoto(ctx.chat.id, photo, { caption, ...opts });
  anchorMsgId.set(uid, m.message_id);
  return m;
}

async function clearAnchor(ctx) {
  const uid = ctx.from?.id;
  const id = anchorMsgId.get(uid);
  if (id) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, id); } catch (e) {}
    anchorMsgId.delete(uid);
  }
}

async function getAdminPanelText(username) {
  const [pendingDrafts, activeAuctions, bannedUsers] = await Promise.all([
    AuctionDraft.countDocuments({ status: 'pending_review' }),
    Auction.countDocuments({ status: 'active' }),
    User.countDocuments({ isAuctionBanned: true })
  ]);
  return `👑 <b>Админ-панель</b>\n\nДобро пожаловать, @${username || 'админ'}!\n\n📊 Статистика:\n📝 Ожидают проверки: ${pendingDrafts}\n🟢 Активных аукционов: ${activeAuctions}\n🚫 Заблокированных: ${bannedUsers}\n\nИспользуйте кнопки ниже:`;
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
  anchorMsgId,
  isAdmin,
  renderScreen,
  renderPhotoScreen,
  clearAnchor,
  getAdminPanelText,
  requireUsername
};