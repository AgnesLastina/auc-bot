const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const { Markup } = require('telegraf');
const { isAdmin } = require('./_utils');

bot.command('reset_all', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  await ctx.reply('⚠️ *ВНИМАНИЕ!*\n\nУдалить все аукционы и черновики?', { parse_mode: 'Markdown', ...Markup.inlineKeyboard([[Markup.button.callback('✅ Да', 'confirm_reset_all')], [Markup.button.callback('❌ Нет', 'cancel_reset')]]) });
});

bot.action('cancel_reset', async (ctx) => { await ctx.answerCbQuery(); await ctx.deleteMessage(); await ctx.reply('❌ Отменено'); });

bot.action('confirm_reset_all', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isAdmin(ctx)) return;
  try {
    const dA = await Auction.deleteMany({}), dD = await AuctionDraft.deleteMany({});
    await ctx.editMessageText(`✅ *Очищено!*\nАукционов: ${dA.deletedCount}\nЧерновиков: ${dD.deletedCount}`, { parse_mode: 'Markdown' });
  } catch (e) { await ctx.editMessageText('❌ Ошибка'); }
});

bot.command('reset_drafts', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  const r = await AuctionDraft.deleteMany({});
  await ctx.reply(`✅ Удалено черновиков: ${r.deletedCount}`);
});

bot.command('reset_auctions', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  const r = await Auction.deleteMany({});
  await ctx.reply(`✅ Удалено аукционов: ${r.deletedCount}`);
});

module.exports = {};
