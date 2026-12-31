const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const config = require('../../config');
const { Markup } = require('telegraf');
const { lastBotMsgId, replyWithKeyboard } = require('./_utils');

bot.action(/^report_auction_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery(); ctx.session.reportAuctionId = ctx.match[1];
  const prev = lastBotMsgId.get(ctx.from.id); if (prev) try { await ctx.telegram.deleteMessage(ctx.chat.id, prev); } catch(e){}
  const msg = await ctx.reply('📋 *Жалоба*\n\nОпишите причину в одном сообщении:', { parse_mode: 'Markdown', reply_markup: { force_reply: true } });
  lastBotMsgId.set(ctx.from.id, msg.message_id);
});

bot.on('text', async (ctx, next) => {
  const rid = ctx.session?.reportAuctionId; if (!rid) return next();
  delete ctx.session.reportAuctionId;
  const a = await Auction.findById(rid);
  await ctx.telegram.sendMessage(config.ADMIN_CHAT_ID, `🚨 *ЖАЛОБА*\n\n👤 От: @${ctx.from.username || 'нет'} | ${ctx.from.id}\n🆔 #${rid.slice(-6)}\n📝 Причина: ${ctx.message.text}\n\n[🔗](${a?.channelPostUrl || ''})`, { parse_mode: 'Markdown', disable_web_page_preview: true });
  await replyWithKeyboard(ctx, '✅ Жалоба отправлена.');
});

module.exports = {};
