const path = require('path');
const cron = require('node-cron');
const { connectDB } = require('./db/mongo');
const bot = require('./bot/bot');
const logger = require('./utils/logger');
const scheduler = require('./services/scheduler.service');
const auctionService = require('./services/auction.service');
const kkOrderService = require('./services/kk-order.service');
const { preflightCheckDir, safeRequire } = require('./utils/preflight');

auctionService.setBot(bot);
scheduler.setBot(bot);

console.log('=== Starting Horse Auction Bot ===');

console.log('🔎 Проверка синтаксиса всех файлов src/...');
const srcDir = __dirname;
const syntaxOk = preflightCheckDir(srcDir);

if (!syntaxOk) {
  console.error('\n❌ Найдены синтаксические ошибки. Запуск остановлен.');
  console.error('⛔ Исправьте файлы выше и перезапустите.\n');
  process.exit(1);
}

console.log('✅ Синтаксис всех файлов в порядке\n');

console.log('📦 Подключение модулей...');

const load = (label, fn) => {
  try {
    fn();
    console.log(`✅ ${label} loaded`);
  } catch (e) {
    console.error(`❌ ${label}: ${e.message}`);
    if (e.stack) {
      const stackLines = e.stack.split('\n')
        .map(l => l.trim())
        .filter(l => l.includes('.js:') && !l.includes('node:internal') && !l.includes('preflight.js'));
      for (const line of stackLines.slice(0, 3)) {
        console.error(`   ${line}`);
      }
    }
  }
};

// ===== Основные модули команд =====
load('_utils.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/_utils.js')));
load('start.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/start.js')));
load('menu.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/menu.js')));
load('my-auctions.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/my-auctions.js')));
load('kk-orders.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/kk-orders.js')));
load('admin-settings.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/admin-settings.js')));
load('admin-panel.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/admin-panel.js')));
load('admin-resets.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/admin-resets.js')));
load('reports.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/reports.js')));

// ===== Хендлеры =====
load('admin.js', () => safeRequire(path.resolve(__dirname, 'bot/handlers/admin.js')));
load('bids.js', () => safeRequire(path.resolve(__dirname, 'bot/handlers/bids.js')));

// ===== Отложенные обработчики =====
setTimeout(() => {
  console.log('⏳ Загрузка отложенных обработчиков...');

  load('callback/index.js', () => safeRequire(path.resolve(__dirname, 'bot/handlers/callback/index.js')));
  load('drafts.js', () => {
    const m = safeRequire(path.resolve(__dirname, 'bot/handlers/drafts.js'));
    if (typeof m === 'function') m(bot);
  });
  load('templates.js', () => {
    const m = safeRequire(path.resolve(__dirname, 'bot/handlers/templates.js'));
    if (typeof m === 'function') m(bot);
  });
  load('message.js', () => {
    const m = safeRequire(path.resolve(__dirname, 'bot/handlers/message.js'));
    if (typeof m === 'function') m(bot);
  });
}, 100);

// ===== Очистка КК-заказов =====
cron.schedule('*/30 * * * * *', async () => {
  try {
    const n = await kkOrderService.cleanupExpired();
    if (n > 0) logger.info(`KK orders cleaned: ${n}`);
  } catch (e) {
    logger.error('KK cleanup error:', e.message);
  }
});

const start = async () => {
  try {
    await connectDB();
    console.log('⏳ Launching bot...');
    bot.launch({ dropPendingUpdates: false, allowedUpdates: [] })
      .then(() => console.log('ℹ️ bot.launch() завершился'))
      .catch((err) => console.error('❌ Launch error:', err.message));
    setTimeout(() => {
      console.log('🚀 Bot is running!');
      logger.info('Bot started');
      scheduler.start();
    }, 2000);
  } catch (error) {
    console.error('❌ Start error:', error.message);
    setTimeout(start, 5000);
  }
};

process.once('SIGINT', () => { bot.stop('SIGINT'); scheduler.stop(); process.exit(0); });
process.once('SIGTERM', () => { bot.stop('SIGTERM'); scheduler.stop(); process.exit(0); });

start();
