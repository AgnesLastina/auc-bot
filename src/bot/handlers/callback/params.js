// src/bot/handlers/callback/params.js
const bot = require('../../bot');
const Auction = require('../../../db/models/Auction');
const AuctionDraft = require('../../../db/models/AuctionDraft');

bot.action(/^show_params_(.+)$/, async (ctx) => {
  const auctionId = ctx.match[1];
  try {
    let auction = await Auction.findById(auctionId);
    if (!auction) auction = await AuctionDraft.findById(auctionId);
    if (!auction) {
      await ctx.answerCbQuery('❌ Аукцион не найден', { show_alert: true });
      return;
    }
    const paramPhotos = auction.data?.paramPhotos || [];
    if (paramPhotos.length === 0) {
      await ctx.answerCbQuery('❌ Продавец не добавил фото параметров', { show_alert: true });
      return;
    }
    const mediaGroup = paramPhotos.map(fileId => ({ type: 'photo', media: fileId }));
    await ctx.answerCbQuery('📋 Параметры отправлены в ЛС', { show_alert: true });
    await ctx.telegram.sendMessage(ctx.from.id, '📋 *Фото параметров лошади:*', { parse_mode: 'Markdown' });
    await ctx.telegram.sendMediaGroup(ctx.from.id, mediaGroup);
  } catch (error) {
    console.error('Error showing params:', error);
    await ctx.answerCbQuery('❌ Ошибка при отправке параметров', { show_alert: true });
  }
});

bot.action(/^admin_check_params_(.+)$/, async (ctx) => {
  const draftId = ctx.match[1];
  try {
    const draft = await AuctionDraft.findById(draftId);
    if (!draft) {
      await ctx.answerCbQuery('❌ Черновик не найден', { show_alert: true });
      return;
    }
    const paramPhotos = draft.data?.paramPhotos || [];
    if (paramPhotos.length === 0) {
      await ctx.answerCbQuery('❌ Продавец не добавил фото параметров', { show_alert: true });
      return;
    }
    const mediaGroup = paramPhotos.map(fileId => ({ type: 'photo', media: fileId }));
    await ctx.answerCbQuery('📋 Параметры показаны');
    await ctx.reply(`📋 *Фото параметров для аукциона #${draftId.toString().slice(-6)}*`, { parse_mode: 'Markdown' });
    await ctx.telegram.sendMediaGroup(ctx.chat.id, mediaGroup);
  } catch (error) {
    console.error('Error showing admin params:', error);
    await ctx.answerCbQuery('❌ Ошибка', { show_alert: true });
  }
});
