// src/index.js
const path = require('path');
const { connectDB } = require('./db/mongo');
const bot = require('./bot/bot');
const logger = require('./utils/logger');
const scheduler = require('./services/scheduler.service');
const auctionService = require('./services/auction.service');
const { preflightCheck, preflightCheckDir, safeRequire } = require('./utils/preflight');

auctionService.setBot(bot);
scheduler.setBot(bot);

console.log('=== Starting Horse Auction Bot ===');

// ========== ШАГ 1: Проверка синтаксиса всех ключевых файлов ==========
console.log('🔎 Проверка синтаксиса файлов...');

const SYNTAX_CHECK_FILES = [
  './bot/commands/start.js',
  './bot/handlers/admin.js',
  './bot/handlers/bids.js',
  './bot/handlers/message.js',
  './bot/handlers/drafts.js',
  './bot/handlers/templates.js',
  './bot/handlers/draft.handler.js',
  './bot/handlers/photo.handler.js',
  './bot/handlers/ocrPreview.js',
  './bot/handlers/callback/index.js',
  './bot/handlers/callback/constants.js',
  './bot/handlers/callback/template.js',
  './bot/handlers/callback/params.js',
  './bot/handlers/callback/category.js',
  './bot/handlers/callback/ocr.js',
  './bot/handlers/callback/photos.js',
  './bot/handlers/callback/pagination.js',
  './bot/handlers/callback/species.js',
  './bot/handlers/callback/accessory-potion.js',
  './bot/handlers/callback/mutations.js',
  './bot/handlers/callback/horse-edit.js',
  './bot/handlers/callback/accessory-edit.js',
  './bot/handlers/callback/common-fields.js',
  './bot/handlers/callback/template-save.js',
  './bot/handlers/callback/publish.js',
  './bot/handlers/callback/admin-send.js',
  './bot/handlers/callback/verification.js'
];

let syntaxErrors = 0;
for (const rel of SYNTAX_CHECK_FILES) {
  const abs = path.resolve(__dirname, rel);
  const res = preflightCheck(abs);
  if (!res.ok) {
    syntaxErrors++;
    console.error(res.message);
  }
}

// Дополнительно — проверяем всю папку callback/ (на случай лишних файлов)
console.log('🔎 Проверка папки callback/...');
const cbDirOk = preflightCheckDir(path.resolve(__dirname, 'bot/handlers/callback'));
if (!cbDirOk) syntaxErrors++;

if (syntaxErrors > 0) {
  console.error(`\n❌ Найдено синтаксических ошибок: ${syntaxErrors}`);
  console.error('⛔ Запуск остановлен. Исправьте файлы выше и перезапустите.\n');
  process.exit(1);
}

console.log('✅ Синтаксис всех файлов в порядке\n');

// ========== ШАГ 2: Подключение модулей ==========
console.log('📦 Подключение модулей...');

const load = (label, fn) => {
  try {
    fn();
    console.log(`✅ ${label} loaded`);
  } catch (e) {
    console.error(`❌ ${label}: ${e.message}`);
    if (e.stack) {
      const first = e.stack.split('\n').find(l => l.includes('.js:'));
      if (first) console.error(`   ${first.trim()}`);
    }
  }
};

load('start.js', () => safeRequire(path.resolve(__dirname, 'bot/commands/start.js')));
load('admin.js', () => safeRequire(path.resolve(__dirname, 'bot/handlers/admin.js')));
load('bids.js', () => safeRequire(path.resolve(__dirname, 'bot/handlers/bids.js')));
// horseParams.js не грузим: логика params_ уже в start.js (handleShowParams)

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
