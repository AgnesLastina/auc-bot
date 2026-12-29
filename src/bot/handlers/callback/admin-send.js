// src/bot/handlers/callback/admin-send.js
const settingsService = require('../../../services/settings.service');
const auctionService = require('../../../services/auction.service');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const config = require('../../../config');
const moment = require('moment');
const {
  formatHorseTemplate,
  formatAccessoryTemplate,
  formatPotionTemplate
} = require('../../../utils/helpers');

async function sendToAdminChat(ctx, draft, isManual = false) {
  const settings = await settingsService.get();
  const user = await User.findOne({ telegramId: draft.userId });
  const si = user ? { username: user.username, telegramId: user.telegramId } : null;
  const db = draft.data.startPrice || '0';

  let t;
  if (draft.category === 'horse') t = formatHorseTemplate({ ...draft.data, currentBid: db, leader: '________' }, si, true);
  else if (draft.category === 'accessory') t = formatAccessoryTemplate({ ...draft.data, currentBid: db, leader: '________' }, si, true);
  else t = formatPotionTemplate({ ...draft.data, currentBid: db, leader: '________' }, si, true);

  const manualBadge = isManual ? '\n✍️ *Режим: ручное заполнение*' : '\n📸 *Режим: фото*';

  const am = `${t}\n\n━━━━━━━━━━━━━━━━\n🆔 ID: #${draft._id.toString().slice(-6)}\n👤 Продавец: @${user?.username || 'нет'} | ${draft.userId}\n📅 Дата: ${moment().format('DD.MM.YYYY HH:mm')} МСК\n📦 Категория: ${draft.category === 'horse' ? 'Лошадь' : draft.category === 'accessory' ? 'Аксессуар' : 'Зелье'}${manualBadge}`;

  if (!isManual) {
    console.log('📸 Заполнено с фото → авто-публикация');

    try {
      if (draft.data.mainPhoto) {
        await ctx.telegram.sendPhoto(config.ADMIN_CHAT_ID, draft.data.mainPhoto, {
          caption: am + '\n\n🚀 *Публикуется автоматически*',
          parse_mode: 'HTML'
        });
      } else {
        await ctx.telegram.sendMessage(config.ADMIN_CHAT_ID, am + '\n\n🚀 *Публикуется автоматически*', {
          parse_mode: 'HTML'
        });
      }
    } catch (e) {
      console.warn('Could not notify admin:', e.message);
    }

    try {
      const auction = await auctionService.approveAuction(draft._id, 0);

      try {
        await ctx.telegram.sendMessage(
          draft.userId,
          `✅ Ваш аукцион опубликован на канале!\n\n${auction.channelPostUrl || ''}`
        );
      } catch (e) {}

      try {
        await ctx.telegram.sendMessage(
          config.ADMIN_CHAT_ID,
          `✅ Аукцион #${draft._id.toString().slice(-6)} опубликован автоматически.\n[🔗 Перейти к посту](${auction.channelPostUrl || ''})`,
          { parse_mode: 'Markdown', disable_web_page_preview: true }
        );
      } catch (e) {}
    } catch (err) {
      console.error('Auto-publish error:', err);
      const keyboardMsg = await ctx.telegram.sendMessage(
        config.ADMIN_CHAT_ID,
        `⚠️ Не удалось опубликовать автоматически: ${err.message}\n\nПроверьте вручную.`,
        keyboards.adminModerationKeyboard(draft._id)
      );
      await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
    }
    return;
  }

  console.log('✍️ Ручное заполнение → проверка');

  if (draft.data.mainPhoto) {
    await ctx.telegram.sendPhoto(config.ADMIN_CHAT_ID, draft.data.mainPhoto, { caption: am, parse_mode: 'HTML' });
  } else {
    await ctx.telegram.sendMessage(config.ADMIN_CHAT_ID, am, { parse_mode: 'HTML' });
  }

  const paramPhotos = draft.data.paramPhotos || [];
  const shouldVerify = settings.autoVerify && paramPhotos.length > 0;

  if (shouldVerify) {
    const waitMsg = await ctx.telegram.sendMessage(
      config.ADMIN_CHAT_ID,
      '⏳ *Обработка...*\n\nСкоро появятся кнопки модерации.',
      { parse_mode: 'Markdown' }
    );

    const { runVerification } = require('./verification');
    runVerification(ctx, draft, waitMsg.message_id).catch(err => {
      console.error('Verification error:', err);
    });

    await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: waitMsg.message_id });
    return;
  }

  if (paramPhotos.length === 0) {
    await ctx.telegram.sendMessage(
      config.ADMIN_CHAT_ID,
      '⚠️ Продавец не прикрепил фото параметров. Проверка пропущена. Проверьте вручную.',
      { parse_mode: 'Markdown' }
    );
  }

  const keyboardMsg = await ctx.telegram.sendMessage(
    config.ADMIN_CHAT_ID,
    'Действия модерации:',
    keyboards.adminModerationKeyboard(draft._id)
  );

  await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
}

module.exports = { sendToAdminChat };
