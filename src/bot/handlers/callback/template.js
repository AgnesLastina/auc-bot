// src/bot/handlers/callback/template.js
const stateManager = require('../../../fsm/state.manager');
const auctionKeyboards = require('../../keyboards/auction');
const User = require('../../../db/models/User');
const {
  formatHorseTemplate,
  formatAccessoryTemplate,
  formatPotionTemplate
} = require('../../../utils/helpers');

async function showAuctionTemplate(ctx, category, draft, userId) {
  let template, keyboard;
  const user = await User.findOne({ telegramId: userId });
  const sellerInfo = user ? { username: user.username, telegramId: user.telegramId } : null;

  if (category === 'horse') {
    template = formatHorseTemplate(draft.data || {}, sellerInfo, false);
    keyboard = auctionKeyboards.horseEditKeyboard();
  } else if (category === 'accessory') {
    template = formatAccessoryTemplate(draft.data || {}, sellerInfo, false);
    keyboard = auctionKeyboards.accessoryEditKeyboard();
  } else {
    template = formatPotionTemplate(draft.data || {}, sellerInfo, false);
    keyboard = auctionKeyboards.potionEditKeyboard();
  }

  const mainPhoto = draft.data.mainPhoto;
  let msgId;

  if (mainPhoto) {
    const msg = await ctx.telegram.sendPhoto(ctx.chat.id, mainPhoto, {
      caption: template, parse_mode: 'HTML', reply_markup: keyboard.reply_markup
    });
    msgId = msg.message_id;
  } else {
    const msg = await ctx.telegram.sendMessage(ctx.chat.id, template, {
      parse_mode: 'HTML', reply_markup: keyboard.reply_markup
    });
    msgId = msg.message_id;
  }

  stateManager.updateState(ctx, { templateMessageId: msgId });
}

module.exports = { showAuctionTemplate };
