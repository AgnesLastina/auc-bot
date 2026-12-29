// src/bot/handlers/callback/constants.js
const constants = require('../../utils/constants');

// Конфиги для пагинации
const PAGE_CONFIGS = {
  'species_select': { items: constants.HORSE_SPECIES, title: 'Выберите вид:', backAction: 'species_select_back' },
  'size_select': { items: constants.HORSE_SIZES, title: 'Выберите рост:', backAction: 'edit_back' },
  'wings_select': { items: constants.WINGS, title: 'Выберите крылья:', backAction: 'wings_select_back' },
  'mutation_select': { items: constants.MUTATIONS, title: 'Выберите мутацию:', backAction: 'mutation_select_back' },
  'accessory_name_select': { items: constants.ACCESSORY_ALL, title: 'Выберите аксессуар:', backAction: 'accessory_name_back' },
  'potion_select': { items: constants.POTION_ALL, title: 'Выберите зелье:', backAction: 'potion_name_back' },
  'accessory_type_select': { items: constants.ACCESSORY_TYPES, title: 'Выберите тип:', backAction: 'edit_back' },
  'accessory_theme_select': { items: constants.ACCESSORY_THEMES, title: 'Выберите тему:', backAction: 'edit_back' }
};

// Конфиги для алфавитного фильтра
const ALPHABET_CONFIGS = {
  'species': { items: constants.HORSE_SPECIES, title: 'Виды лошадей' },
  'wings': { items: constants.WINGS, title: 'Крылья' },
  'mutation': { items: constants.MUTATIONS, title: 'Мутации' },
  'accessory': { items: constants.ACCESSORY_ALL, title: 'Аксессуары' },
  'potion': { items: constants.POTION_ALL, title: 'Зелья' }
};

module.exports = { PAGE_CONFIGS, ALPHABET_CONFIGS };
