// src/bot/commands/start.js
const mongoose = require('mongoose');
const bot = require('../bot');
const auctionService = require('../../services/auction.service');
const keyboards = require('../keyboards/main');
const User = require('../../db/models/User');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const config = require('../../config');
const { replyWithKeyboard, getAdminPanelText, isAdmin } = require('./_utils');

bot.use(async (ctx, next) => {
  const txt = ctx.message?.text;
  if (txt && ctx.from?.id) {
    const cmds = ['🛒 Создать аукцион', '📋 Мои аукционы', '🎯 Активные участия', '👤 Профиль', '🔔 Настройки уведомлений', '🆘 Поддержка / Спор', '👑 Админ-панель', '👤 Обычное меню', '📝 Ожидают проверки', '🟢 Активные аукционы', '🚫 Заблокированные', '📋 Логи модерации', '⚙️ Настройки бота', '🏆 Рейтинг', '💰 Баланс', '/start', '/status'];
    if (cmds.includes(txt)) setTimeout(async () => { try { await ctx.deleteMessage(); } catch (e) {} }, 500);
  }
  return next();
});

async function handleShowParams(ctx, auctionId) {
  if (!mongoose.isValidObjectId(auctionId)) {
    await ctx.reply('❌ Аукцион не найден');
    return;
  }

  try {
    let auction = await Auction.findById(auctionId);
    if (!auction) auction = await AuctionDraft.findById(auctionId);
    if (!auction) { await ctx.reply('❌ Аукцион не найден'); return; }

    const allPhotos = auction.allPhotos || auction.photos || auction.data?.paramPhotos || [];
    if (allPhotos.length === 0) {
      await ctx.reply('❌ Для этой лошади нет дополнительных фото параметров');
      await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
      return;
    }

    const user = await User.findOne({ telegramId: auction.userId });
    const sellerInfo = user ? `@${user.username || 'нет'}` : 'неизвестен';

    await ctx.reply(
      '📋 <b>Параметры лошади</b>\n\n' +
      `🐴 Вид: ${auction.data?.species || 'Не указан'}\n` +
      `📏 Рост: ${auction.data?.size || 'Не указан'}\n` +
      `🚻 Пол: ${auction.data?.gender || 'Не указан'}\n` +
      `🪽 Крылья: ${auction.data?.wings || 'нет'}\n` +
      `🧬 Мутации: ${auction.data?.mutations || 'нет'}\n` +
      `👑 Элдер: ${auction.data?.elder || 'нет'}\n\n` +
      `👤 Продавец: ${sellerInfo}\n\n` +
      `📸 Ниже представлены фото параметров:`,
      { parse_mode: 'HTML' }
    );

    const paramsPhotos = (auction.data?.paramPhotos && auction.data.paramPhotos.length > 0)
      ? auction.data.paramPhotos
      : allPhotos.slice(1);

    if (paramsPhotos.length === 1) {
      await ctx.replyWithPhoto(paramsPhotos[0]);
    } else if (paramsPhotos.length > 1) {
      const mediaGroup = paramsPhotos.map((photo, index) => ({
        type: 'photo',
        media: photo,
        caption: index === 0 ? `📸 Фото параметров лошади (${paramsPhotos.length} шт.)` : ''
      }));
      await ctx.replyWithMediaGroup(mediaGroup);
    }

    if (auction.channelPostUrl) {
      await ctx.reply('🔗 Нажмите кнопку ниже, чтобы перейти к аукциону:', {
        reply_markup: { inline_keyboard: [[{ text: '🔗 Перейти к аукциону', url: auction.channelPostUrl }]] }
      });
    }

    // ✅ Возвращаем клавиатуру
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  } catch (error) {
    console.error('Horse params error:', error);
    await ctx.reply('❌ Ошибка при загрузке параметров');
    await replyWithKeyboard(ctx, '📋 Главное меню', keyboards.mainMenuKeyboard(isAdmin(ctx)));
  }
}

bot.start(async (ctx) => {
  const userId = ctx.from.id;
  const payload = ctx.startPayload;

  if (payload) {
    const [action, ...idParts] = payload.split('_');
    const auctionId = idParts.join('_');
    const bids = require('../handlers/bids');
    if (action === 'bid') return bids.handleBid(ctx, auctionId);
    if (action === 'watch') return bids.handleWatch(ctx, auctionId);
    if (action === 'cancelbid') return bids.handleCancelBid(ctx, auctionId);
    if (action === 'buyout') return bids.handleBuyout(ctx, auctionId);
    if (action === 'params') return handleShowParams(ctx, auctionId);
  }

  if (isAdmin(ctx)) return replyWithKeyboard(ctx, await getAdminPanelText(ctx.from.username), keyboards.adminPanelKeyboard());

  await auctionService.findOrCreateUser(userId, ctx.from);
  const welcome = `༅༄࿓ Добро пожаловать в LUNALO!\n\nЗакрепите сообщение и используйте команду /start, если кнопки исчезнут!\n\nПожалуйста, сообщайте Агнес, если:\n• Пропала клавиатура\n• Возникла ошибка\n\nИспользуйте кнопки ниже.`;
  await replyWithKeyboard(ctx, welcome);
});

bot.command('status', async (ctx) => {
  if (!isAdmin(ctx)) return replyWithKeyboard(ctx, '⛔ Отказано');
  const health = require('../../services/health.service');
  const s = health.getStatus(), stats = await health.getStats();
  await replyWithKeyboard(ctx, `📊 *Bot Status*\n\n✅ Status: ${s.healthy ? 'Healthy' : 'Issues'}\n⏱ Uptime: ${s.uptime}\n🗄 DB: ${s.dbConnected ? 'OK' : 'Fail'}\n⚠️ Errors: ${s.errors}\n\n📈 *Stats*\n🟢 Auctions: ${stats.activeAuctions}\n📝 Pending: ${stats.pendingDrafts}\n🚫 Banned: ${stats.bannedUsers}\n👥 Users: ${stats.totalUsers}`, { parse_mode: 'Markdown' });
});

module.exports = { handleShowParams, replyWithKeyboard, getAdminPanelText };
