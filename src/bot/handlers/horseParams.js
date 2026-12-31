// src/bot/handlers/horseParams.js
const mongoose = require('mongoose');
const bot = require('../bot');
const Auction = require('../../db/models/Auction');
const AuctionDraft = require('../../db/models/AuctionDraft');
const User = require('../../db/models/User');
const keyboards = require('../keyboards/main');
const config = require('../../config');

bot.command('start', async (ctx, next) => {
  const startPayload = ctx.startPayload;

  if (!startPayload || !startPayload.startsWith('params_')) {
    return next();
  }

  const auctionId = startPayload.replace('params_', '');

  if (!mongoose.isValidObjectId(auctionId)) {
    await ctx.reply('❌ Аукцион не найден');
    await ctx.reply('📋 Главное меню', keyboards.mainMenuKeyboard(config.ADMIN_IDS.includes(ctx.from.id)));
    return;
  }

  try {
    let auction = await Auction.findById(auctionId);
    if (!auction) auction = await AuctionDraft.findById(auctionId);
    if (!auction) {
      await ctx.reply('❌ Аукцион не найден');
      await ctx.reply('📋 Главное меню', keyboards.mainMenuKeyboard(config.ADMIN_IDS.includes(ctx.from.id)));
      return;
    }

    const allPhotos = auction.allPhotos || auction.photos || auction.data?.paramPhotos || [];

    if (allPhotos.length === 0) {
      await ctx.reply('❌ Для этой лошади нет дополнительных фото параметров');
      await ctx.reply('📋 Главное меню', keyboards.mainMenuKeyboard(config.ADMIN_IDS.includes(ctx.from.id)));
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

    // ✅ Возвращаем клавиатуру
    await ctx.reply('📋 Главное меню', keyboards.mainMenuKeyboard(config.ADMIN_IDS.includes(ctx.from.id)));
  } catch (error) {
    console.error('Horse params error:', error);
    await ctx.reply('❌ Ошибка при загрузке параметров');
    await ctx.reply('📋 Главное меню', keyboards.mainMenuKeyboard(config.ADMIN_IDS.includes(ctx.from.id)));
  }
});

module.exports = {};
