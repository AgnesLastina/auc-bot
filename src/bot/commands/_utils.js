const config = require('../../config');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const keyboards = require('../keyboards/main');

const lastBotMsgId = new Map();
const isAdmin = (ctx) => config.ADMIN_IDS.includes(ctx.from?.id);

async function replyWithKeyboard(ctx, text, extra = {}) {
  const uid = ctx.from?.id;
  if (!extra.reply_markup) extra.reply_markup = keyboards.mainMenuKeyboard(isAdmin(ctx)).reply_markup;
  const prevId = lastBotMsgId.get(uid);
  if (prevId) try { await ctx.telegram.deleteMessage(ctx.chat.id, prevId); } catch (e) {}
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

module.exports = { lastBotMsgId, isAdmin, replyWithKeyboard, getAdminPanelText };
