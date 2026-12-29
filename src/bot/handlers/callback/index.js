// src/bot/handlers/callback/index.js
// Точка входа: просто импортируем все модули, чтобы они зарегистрировали хендлеры.
// Порядок импорта не важен, но важен факт импорта.

require('./params');
require('./category');
require('./ocr');
require('./photos');
require('./pagination');
require('./species');
require('./accessory-potion');
require('./mutations');
require('./horse-edit');
require('./accessory-edit');
require('./common-fields');
require('./template-save');
require('./publish');

// Экспортируем функции, которые нужны другим модулям/файлам
module.exports = {
  ...require('./template'),
  ...require('./admin-send'),
  ...require('./verification'),
};
