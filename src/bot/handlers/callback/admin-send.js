const settingsService = require('../../../services/settings.service');
const auctionService = require('../../../services/auction.service');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const User = require('../../../db/models/User');
const config = require('../../../config');
const moment = require('moment');
const { formatHorseTemplate, formatAccessoryTemplate, formatPotionTemplate } = require('../../../utils/helpers');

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

  try {
    if (draft.data.mainPhoto) {
      await ctx.telegram.sendPhoto(config.ADMIN_CHAT_ID, draft.data.mainPhoto, { caption: am, parse_mode: 'HTML' });
    } else {
      await ctx.telegram.sendMessage(config.ADMIN_CHAT_ID, am, { parse_mode: 'HTML' });
    }
  } catch (e) { console.warn('Could not notify admin:', e.message); }

  // Только уведомление админу. Публикацию выполняет publish.js
  const keyboardMsg = await ctx.telegram.sendMessage(
    config.ADMIN_CHAT_ID,
    'Действия модерации:',
    keyboards.adminModerationKeyboard(draft._id)
  );
  await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });

  return { published: false };
}

module.exports = { sendToAdminChat };
