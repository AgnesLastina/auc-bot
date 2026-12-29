// src/bot/router.js
// Полноценный роутер для FSM-сценария /create.
// Использует AuctionFSM из ../fsm/auction.fsm (полная версия, без ./state).

const { AuctionFSM } = require('../fsm/auction.fsm');

function router(bot) {
  console.log('📡 Router loaded');

  // START
  bot.start(async (ctx) => {
    console.log('START triggered');
    return ctx.reply(
      `👋 Привет!\n\n` +
      `Я бот аукционов.\n\n` +
      `Команды:\n` +
      `/create — создать аукцион`
    );
  });

  // CREATE
  bot.command('create', async (ctx) => {
    console.log('CREATE triggered');
    return AuctionFSM.start(ctx);
  });

  // TEXT FSM
  bot.on('text', async (ctx, next) => {
    const text = ctx.message?.text;
    if (!text) return next();
    if (text.startsWith('/')) return next();

    console.log('TEXT:', text);
    return AuctionFSM.handleText(ctx);
  });

  // CALLBACK FSM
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
