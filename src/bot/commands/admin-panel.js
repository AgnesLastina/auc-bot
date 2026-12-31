const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const ModerationLog = require('../../db/models/ModerationLog');
const moment = require('moment');
const keyboards = require('../keyboards/main');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, isAdmin, replyWithKeyboard, getAdminPanelText } = require('./_utils');

bot.hears('👑 Админ-панель', async (ctx) => {
  if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано');
  await replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());
});

bot.hears('📝 Ожидают проверки', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true }).distinct('telegramId');
  if (banned.length) await AuctionDraft.deleteMany({ userId: { $in: banned }, status: 'pending_review' });
  const pending = await AuctionDraft.find({ status: 'pending_review' }).sort({ createdAt: -1 }).limit(20);
  if (!pending.length) return replyWithKeyboard(ctx, 'Нет аукционов на проверке.', keyboards.adminPanelKeyboard());
  let msg = '📝 *На проверке:*\n\n';
  for (const d of pending) {
    const u = await User.findOne({ telegramId: d.userId });
    msg += `🆔 #${d._id.toString().slice(-6)}\n📦 ${d.category === 'horse' ? 'Лошадь' : d.category === 'accessory' ? 'Аксессуар' : 'Зелье'}\n👤 @${u?.username || 'нет'} | ${d.userId}\n\n`;
  }
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

bot.hears('🟢 Активные аукционы', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const active = await Auction.find({ status: 'active' }).sort({ createdAt: -1 }).limit(20);
  if (!active.length) return replyWithKeyboard(ctx, 'Нет активных.', keyboards.adminPanelKeyboard());
  let msg = '🟢 *Активные:*\n\n';
  for (const a of active) msg += `🆔 #${a._id.toString().slice(-6)}\n📦 ${a.data.name || a.data.species || 'Аукцион'}\n💰 ${a.currentBidDisplay || a.currentBid || 0}\n📅 ${moment(a.endDate).format('DD.MM.YYYY HH:mm')}\n\n`;
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

bot.hears('🚫 Заблокированные', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const banned = await User.find({ isAuctionBanned: true });
  if (!banned.length) return replyWithKeyboard(ctx, 'Нет заблокированных.', keyboards.adminPanelKeyboard());
  for (const u of banned) {
    const prev = lastBotMsgId.get(ctx.from.id); if (prev) try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch(e){}
    const msg = await ctx.reply(`🚫 *Заблокирован:*\n\n👤 @${u.username || 'нет'} | ${u.telegramId}\n📝 Причина: ${u.auctionBanReason || 'Не указана'}\n⏰ До: ${u.auctionBanUntil ? moment(u.auctionBanUntil).format('DD.MM.YYYY HH:mm') : 'Навсегда'}`, { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback(`♻️ Разблокировать`, `unban_${u.telegramId}`)]]) });
    lastBotMsgId.set(ctx.from.id, msg.message_id);
  }
});

bot.action(/^unban_(\d+)$/, async (ctx) => {
  if (!isAdmin(ctx)) return ctx.answerCbQuery('⛔ Отказано');
  const uid = parseInt(ctx.match[1]);
  const u = await User.findOne({ telegramId: uid });
  if (!u || !u.isAuctionBanned) return ctx.answerCbQuery('Не заблокирован');
  await User.updateOne({ telegramId: uid }, { isAuctionBanned: false, auctionBanReason: null, auctionBanUntil: null });
  await ModerationLog.create({ targetUserId: uid, adminId: ctx.from.id, action: 'unban' });
  try { await ctx.telegram.sendMessage(uid, '✅ Ограничения сняты.'); } catch (e) {}
  const newText = ctx.callbackQuery.message.text.replace(/🚫 \*Заблокированные\*/, '✅ *Разблокирован*').replace(/♻️ Разблокировать.*/, '✅ *Разблокирован*');
  await ctx.editMessageText(newText, { parse_mode: 'Markdown' });
  await ctx.answerCbQuery('Разблокирован');
});

bot.hears('📋 Логи модерации', async (ctx) => {
  if (!isAdmin(ctx)) return;
  const logs = await ModerationLog.find().sort({ createdAt: -1 }).limit(20);
  if (!logs.length) return replyWithKeyboard(ctx, 'Нет логов.', keyboards.adminPanelKeyboard());
  let msg = '📋 *Последние действия:*\n\n';
  for (const l of logs) {
    const admin = await User.findOne({ telegramId: l.adminId });
    msg += `👮 Админ: @${admin?.username || l.adminId}\n🔧 Действие: ${l.action}\n${l.reason ? `📝 Причина: ${l.reason}\n` : ''}📅 ${moment(l.createdAt).format('DD.MM.YYYY HH:mm')}\n\n`;
  }
  await replyWithKeyboard(ctx, msg, { parse_mode: 'Markdown', ...keyboards.adminPanelKeyboard() });
});

module.exports = {};
