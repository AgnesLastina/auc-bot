const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

// Очередь ID сообщений интерфейса для каждого пользователя
const uiMessages = new Map(); // userId -> [message_id, ...]

const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

function addUiMessage(uid, msgId) {
  if (!uid || !msgId) return;
  const arr = uiMessages.get(uid) || [];
  arr.push(msgId);
  uiMessages.set(uid, arr);
}

// Удаляет ВСЕ предыдущие сообщения интерфейса
async function clearUiMessages(ctx) {
  const uid = ctx.from?.id;
  if (!uid) return;
  const arr = uiMessages.get(uid) || [];
  for (const id of arr) {
    try { await ctx.telegram.deleteMessage(ctx.chat.id, id); } catch (e) {}
  }
  uiMessages.delete(uid);
}

// Удаляет предыдущий интерфейс и отправляет новый экран с reply-клавиатурой
async function replaceInterface(ctx, text, extra = {}) {
  await clearUiMessages(ctx);
  if (!extra.reply_markup) {
    extra.reply_markup = keyboards.mainMenuKeyboard(isAdmin(ctx)).reply_markup;
  }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, extra);
  addUiMessage(ctx.from.id, msg.message_id);
  return msg;
}

// Отправляет сообщение с reply-клавиатурой, НЕ удаляя предыдущее (для уведомлений/ответов)
async function replyWithKeyboard(ctx, text, extra = {}) {
  if (!extra.reply_markup) {
    extra.reply_markup = keyboards.mainMenuKeyboard(isAdmin(ctx)).reply_markup;
  }
  const msg = await ctx.telegram.sendMessage(ctx.chat.id, text, extra);
  return msg;
}

// Отправляет inline-сообщение (например, профиль, списки) и добавляет в очередь на удаление
async function sendUiInline(ctx, text, extra = {}) {
  const msg = await ctx.reply(text, extra);
  addUiMessage(ctx.from.id, msg.message_id);
  return msg;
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
    await ctx.reply('⚠️ *Требуется @username!*\n\nУстановите username в настройках Telegram и нажмите кнопку ещё раз.', { parse_mode: 'Markdown' });
  } catch (e) {}
  return false;
}

module.exports = {
  uiMessages,
  addUiMessage,
  clearUiMessages,
  replaceInterface,
  replyWithKeyboard,
  sendUiInline,
  isAdmin,
  getAdminPanelText,
  requireUsername
};