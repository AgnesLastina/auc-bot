// src/bot/router.js
const { AuctionFSM } = require('../fsm/auction.fsm');

function router(bot) {
  console.log('📡 Router loaded');

  bot.start(async (ctx) => {
    console.log('START triggered');
    return ctx.reply(
      `👋 Привет!\n\n` +
      `Я бот аукционов.\n\n` +
      `Команды:\n` +
      `/create — создать аукцион`
    );
  });

  bot.command('create', async (ctx) => {
    console.log('CREATE triggered');
    return AuctionFSM.start(ctx);
  });

  bot.on('text', async (ctx, next) => {
    const text = ctx.message?.text;
    if (!text) return next();
    if (text.startsWith('/')) return next();

    console.log('TEXT:', text);
    return AuctionFSM.handleText(ctx);
  });

  bot.on('callback_query', async (ctx, next) => {
    const data = ctx.callbackQuery?.data || '';
    if (
      data === 'edit_title' ||
      data === 'edit_price' ||
      data === 'edit_description' ||
      data === 'publish'
    ) {
      return AuctionFSM.handleCallback(ctx);
    }
    return next();
  });
}

module.exports = router;
