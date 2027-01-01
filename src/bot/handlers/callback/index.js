// src/bot/handlers/callback/index.js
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
require('./pin'); // ✅ закреп

module.exports = {
  ...require('./template'),
  ...require('./admin-send'),
  ...require('./verification')
};
