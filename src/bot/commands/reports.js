const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const config = require('../../config');
const { Markup } = require('telegraf');

bot.action(/^report_auction_(.+)$/, async (ctx) => {
  await ctx.answerCbQuery();
  ctx.session.reportAuctionId = ctx.match[1];
  await ctx.reply('📋 <b>Жалоба</b>\n\nОпишите причину в одном сообщении:', {
    parse_mode: 'HTML',
    reply_markup: { force_reply: true }
  });
});

bot.on('text', async (ctx, next) => {
  const rid = ctx.session?.reportAuctionId;
  if (!rid) return next();
  delete ctx.session.reportAuctionId;
  const a = await Auction.findById(rid);
  await ctx.telegram.sendMessage(
    config.ADMIN_CHAT_ID,
    `🚨 <b>ЖАЛОБА</b>\n\n👤 От: @${ctx.from.username || 'нет'} | ${ctx.from.id}\n🆔 #${rid.slice(-6)}\n📝 Причина: ${ctx.message.text}\n\n${a?.channelPostUrl || ''}`,
    { parse_mode: 'HTML', disable_web_page_preview: true }
  );
  await ctx.reply('✅ Жалоба отправлена.');
});

module.exports = {};
