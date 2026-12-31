const { Markup } = require('telegraf');

const KK_PERCENTS = ['<73%', '73%', '78%', '82%', '86%', '>86%'];

function kkMainKeyboard() {
  return Markup.keyboard([
    ['🛒 Купить', '💰 Продать'],
    ['📋 Мои заказы'],
    ['◀️ Назад']
  ]).resize();
}

function kkPercentKeyboard() {
  const rows = [];
  for (let i = 0; i < KK_PERCENTS.length; i += 2) {
    const row = [];
    row.push(Markup.button.callback(KK_PERCENTS[i], `kk_pct_${encodeURIComponent(KK_PERCENTS[i])}`));
    if (KK_PERCENTS[i + 1]) row.push(Markup.button.callback(KK_PERCENTS[i + 1], `kk_pct_${encodeURIComponent(KK_PERCENTS[i + 1])}`));
    rows.push(row);
  }
  rows.push([Markup.button.callback('🔢 Количество', 'kk_quantity')]);
  rows.push([Markup.button.callback('✅ Опубликовать', 'kk_publish'), Markup.button.callback('❌ Отменить', 'kk_cancel')]);
  return Markup.inlineKeyboard(rows);
}

module.exports = { kkMainKeyboard, kkPercentKeyboard, KK_PERCENTS };
