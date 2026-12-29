// src/bot/handlers/horseParams.js
// Обработка deep-link /start params_<auctionId>.
// ВАЖНО: используем bot.command('start', ...) + next(), а не bot.start(...),
// чтобы не перезаписывать обработчик из start.js.
// start.js должен быть загружен РАНЬШЕ и в конце своего bot.start вызывать next().

const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');

bot.command('start', async (ctx, next) => {
  const startPayload = ctx.startPayload;

  if (!startPayload || !startPayload.startsWith('params_')) {
    return next();
  }

  const auctionId = startPayload.replace('params_', '');

  try {
    let auction = await Auction.findById(auctionId);
    if (!auction) auction = await AuctionDraft.findById(auctionId);
    if (!auction) {
      await ctx.reply('❌ Аукцион не найден');
      return;
    }

    const allPhotos = auction.allPhotos || auction.photos || auction.data?.paramPhotos || [];

    if (allPhotos.length === 0) {
      await ctx.reply('❌ Для этой лошади нет дополнительных фото параметров');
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

    // Если фото параметров лежат отдельно в paramPhotos — берём их,
    // иначе (старый формат allPhotos, где первое — основное) отрезаем первое.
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
      await ctx.reply(
        '🔗 Нажмите кнопку ниже, чтобы перейти к аукциону:',
        {
          reply_markup: {
            inline_keyboard: [[
              { text: '🔗 Перейти к аукциону', url: auction.channelPostUrl }
            ]]
          }
        }
      );
    }
  } catch (error) {
    console.error('Horse params error:', error);
    await ctx.reply('❌ Ошибка при загрузке параметров');
  }
});

module.exports = {};
