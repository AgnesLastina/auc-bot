const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const ModerationLog = require('../../db/models/ModerationLog');
const { Markup } = require('telegraf');
const { isAdmin } = require('./_utils');

async function logReset(adminId, action, meta) {
  try { await ModerationLog.create({ adminId, action, meta }); } catch (e) {}
}

bot.command('reset_all', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  await ctx.reply('⚠️ <b>ВНИМАНИЕ!</b>\n\nУдалить все аукционы и черновики?', {
    parse_mode: 'HTML',
    ...Markup.inlineKeyboard([[Markup.button.callback('✅ Да', 'confirm_reset_all')], [Markup.button.callback('❌ Нет', 'cancel_reset')]])
  });
});

bot.action('cancel_reset', async (ctx) => { await ctx.answerCbQuery(); await ctx.deleteMessage(); await ctx.reply('❌ Отменено'); });

bot.action('confirm_reset_all', async (ctx) => {
  await ctx.answerCbQuery();
  if (!isAdmin(ctx)) return;
  try {
    const dA = await Auction.deleteMany({}), dD = await AuctionDraft.deleteMany({});
    await logReset(ctx.from.id, 'reset', { auctions: dA.deletedCount, drafts: dD.deletedCount, type: 'all' });
    await ctx.editMessageText(`✅ <b>Очищено!</b>\nАукционов: ${dA.deletedCount}\nЧерновиков: ${dD.deletedCount}`, { parse_mode: 'HTML' });
  } catch (e) { await ctx.editMessageText('❌ Ошибка'); }
});

bot.command('reset_drafts', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  const r = await AuctionDraft.deleteMany({});
  await logReset(ctx.from.id, 'reset', { drafts: r.deletedCount, type: 'drafts' });
  await ctx.reply(`✅ Удалено черновиков: ${r.deletedCount}`);
});

bot.command('reset_auctions', async (ctx) => {
  if (!isAdmin(ctx)) return ctx.reply('⛔ Отказано');
  const r = await Auction.deleteMany({});
  await logReset(ctx.from.id, 'reset', { auctions: r.deletedCount, type: 'auctions' });
  await ctx.reply(`✅ Удалено аукционов: ${r.deletedCount}`);
});

module.exports = {};
