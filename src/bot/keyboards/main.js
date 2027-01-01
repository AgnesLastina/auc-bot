const { Markup } = require('telegraf');

// Главное inline-меню (входная точка /start и возвраты)
const mainInlineKeyboard = (isAdmin = false) => {
  const rows = [
    [Markup.button.callback('🛒 Создать аукцион', 'nav_create_auction')],
    [Markup.button.callback('🐎 КК кони', 'nav_kk')],
    [Markup.button.callback('📋 Мои аукционы', 'nav_my_auctions'), Markup.button.callback('🎯 Активные участия', 'nav_participations')],
    [Markup.button.callback('🔔 Настройки уведомлений', 'nav_notify'), Markup.button.callback('🆘 Поддержка / Спор', 'nav_support')]
  ];
  if (isAdmin) rows.push([Markup.button.callback('👑 Админ-панель', 'nav_admin')]);
  return Markup.inlineKeyboard(rows);
};

// Профиль (под сообщением профиля)
const profileInlineKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('⚠️ Варны', 'profile_warnings'), Markup.button.callback('🛒 Магазин', 'profile_shop')],
  [Markup.button.callback('◀️ В главное меню', 'nav_main')]
]);

const warningsInlineKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('◀️ Назад', 'nav_profile')]
]);

const shopInlineKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('◀️ Назад', 'nav_profile')]
]);

const notifyInlineKeyboard = (enabled) => Markup.inlineKeyboard([
  [Markup.button.callback(enabled ? '❌ Выключить' : '✅ Включить', enabled ? 'notify_off' : 'notify_on')],
  [Markup.button.callback('◀️ Назад', 'nav_main')]
]);

const adminPanelInlineKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('📝 Ожидают проверки', 'admin_pending'), Markup.button.callback('🟢 Активные аукционы', 'admin_active_0')],
  [Markup.button.callback('🚫 Заблокированные', 'admin_banned'), Markup.button.callback('📋 Логи модерации', 'admin_logs')],
  [Markup.button.callback('⚠️ Варн', 'admin_warn'), Markup.button.callback('➕ Баллы', 'admin_points_add'), Markup.button.callback('➖ Баллы', 'admin_points_remove')],
  [Markup.button.callback('⚙️ Настройки бота', 'admin_settings')],
  [Markup.button.callback('◀️ В главное меню', 'nav_main')]
]);

// Категории, поля, подтверждения — как были
const categoryKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('🐴 Лошадь', 'category_horse')],
  [Markup.button.callback('💍 Аксессуар', 'category_accessory')],
  [Markup.button.callback('🧪 Зелье', 'category_potion')],
  [Markup.button.callback('◀️ Назад', 'back_to_main')]
]);

const yesNoKeyboard = (prefix) => Markup.inlineKeyboard([
  [Markup.button.callback('✅ Да', `${prefix}_yes`), Markup.button.callback('❌ Нет', `${prefix}_no`)],
  [Markup.button.callback('◀️ Назад', `${prefix}_back`)]
]);

const genderKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('♂️ Мужской', 'gender_male'), Markup.button.callback('♀️ Женский', 'gender_female')],
  [Markup.button.callback('◀️ Назад', 'gender_back')]
]);

const currencyKeyboard = () => Markup.inlineKeyboard([
  [Markup.button.callback('💰 Рубли', 'currency_rub')],
  [Markup.button.callback('🥈 Серебро [HL]', 'currency_hl')],
  [Markup.button.callback('🍄 Грибы [CoS]', 'currency_cos')],
  [Markup.button.callback('🪙 Коины [DA]', 'currency_da')],
  [Markup.button.callback('💴 Гривны', 'currency_uah')],
  [Markup.button.callback('💵 Тенге', 'currency_kzt')],
  [Markup.button.callback('◀️ Назад', 'currency_back')]
]);

const auctionBidKeyboard = (auctionId, hasBuyout, category = null) => {
  const botUsername = process.env.BOT_USERNAME || 'HL_automate_bot';
  const buttons = [
    [Markup.button.url('💰 Сделать ставку', `https://t.me/${botUsername}?start=bid_${auctionId}`)],
    [Markup.button.url('🔔 Подписаться', `https://t.me/${botUsername}?start=watch_${auctionId}`)],
    [Markup.button.url('❌ Отменить ставку', `https://t.me/${botUsername}?start=cancelbid_${auctionId}`)]
  ];
  if (hasBuyout) buttons.unshift([Markup.button.url('⚡ Автовыкуп', `https://t.me/${botUsername}?start=buyout_${auctionId}`)]);
  if (category === 'horse') buttons.push([Markup.button.url('📋 Параметры', `https://t.me/${botUsername}?start=params_${auctionId}`)]);
  return Markup.inlineKeyboard(buttons);
};

function adminModerationKeyboard(draftId) {
  return Markup.inlineKeyboard([
    [Markup.button.callback('✅ Одобрить', `admin_approve_${draftId}`), Markup.button.callback('❌ Отклонить', `admin_reject_${draftId}`)],
    [Markup.button.callback('📋 Параметры', `admin_check_params_${draftId}`)],
    [Markup.button.callback('✏️ На доработку', `admin_revision_${draftId}`)]
  ]);
}

function botSettingsKeyboard(settings) {
  const publishModeLabel = settings.publishMode === 'auto' ? '🚀 Режим: АВТО-публикация' : '👮 Режим: РУЧНАЯ публикация';
  const autoVerifyLabel = settings.autoVerify ? '✅ Автопроверка: ВКЛ' : '❌ Автопроверка: ВЫКЛ';
  const chatLabel = settings.cancelledBidsChatId ? `💬 Чат отмен: ${settings.cancelledBidsChatId}` : '💬 Чат отмен: не задан';
  return Markup.inlineKeyboard([
    [Markup.button.callback(publishModeLabel, 'settings_toggle_publish')],
    [Markup.button.callback(autoVerifyLabel, 'settings_toggle_verify')],
    [Markup.button.callback(chatLabel, 'settings_set_cancel_chat')],
    [Markup.button.callback('◀️ Назад', 'admin_panel_back')]
  ]);
}

module.exports = {
  mainInlineKeyboard,
  profileInlineKeyboard,
  warningsInlineKeyboard,
  shopInlineKeyboard,
  notifyInlineKeyboard,
  adminPanelInlineKeyboard,
  categoryKeyboard,
  yesNoKeyboard,
  genderKeyboard,
  currencyKeyboard,
  adminModerationKeyboard,
  auctionBidKeyboard,
  botSettingsKeyboard
};
