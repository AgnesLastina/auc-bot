// src/bot/handlers/callback/verification.js
const axios = require('axios');
const { GoogleGenAI } = require('@google/genai');
const { Markup } = require('telegraf');

const settingsService = require('../../../services/settings.service');
const auctionService = require('../../../services/auction.service');
const keyboards = require('../../keyboards/main');
const AuctionDraft = require('../../../db/models/AuctionDraft');
const config = require('../../../config');

// ============ MODELS ============
// ✅ Только рабочие модели. Убрали несуществующие (3.6-flash-lite → 404).
// Порядок: от быстрой к медленной. Последняя — самая стабильная (lite).
const VERIFY_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.6-pro'
];

// ============ LANGUAGE CHECK ============
async function checkLanguage(imageBuffers) {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const buffers = Array.isArray(imageBuffers) ? imageBuffers : [imageBuffers];

  const prompt = `
Ты — детектор языка интерфейса на скриншотах игры Horse Life.
На фото ${buffers.length} скриншот(ов) из игры.

ТВОЯ ЕДИНСТВЕННАЯ ЗАДАЧА: определить, на каком языке интерфейс игры.

Интерфейс СЧИТАЕТСЯ РУССКИМ, если на скриншоте видны ЛЮБЫЕ из этих слов (или их части):
- Стабилы, Стаби, Стабил, Конюшня
- Информация, Требования, Навыки, Мутации, Питомцы
- Возраст, Пол, Специес, Специи, Личность, Источник
- Взрослый, Взрослая, Ребёнок, Жеребёнок
- Женщина, Мужчина, Женский, Мужской
- Размер, Большой, Маленький, Гигантский, Карликовый, Огромный
- Усиления, Усиление
- Найдено, Не найдено, Пассивный, Пассивная
- Краска, Блестящие, Светящийся, Узор, Волосы, Свечение
- Скрестить, Продать, Экипировать, Значение, Название, Поиск
- Снять все снаряжения, Получить всех детей
- День рождения, Разводился
- Любые другие слова на кириллице

ВАЖНО: если хотя бы ОДНО слово интерфейса на русском — это РУССКИЙ интерфейс.

Интерфейс СЧИТАЕТСЯ АНГЛИЙСКИМ, только если ВСЕ видимые слова интерфейса — на английском.

Верни СТРОГО JSON без markdown:
{
  "isRussian": true | false,
  "confidence": 0.0 - 1.0,
  "reason": "краткое объяснение"
}
`;

  const parts = [{ text: prompt }];
  for (const buf of buffers) {
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: buf.toString('base64') } });
  }

  const payload = {
    contents: [{ role: 'user', parts }],
    config: { responseMimeType: 'application/json', temperature: 0.0 }
  };

  let lastError;
  for (const modelName of VERIFY_MODELS) {
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({ ...payload, model: modelName });
        const text = response.text || '';
        const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const data = JSON.parse(clean);

        console.log(`🌐 Язык: ${data.isRussian ? 'RUSSIAN' : 'ENGLISH'} (${modelName})`);
        return {
          isRussian: !!data.isRussian,
          confidence: typeof data.confidence === 'number' ? data.confidence : 0.5,
          reason: data.reason || ''
        };
      } catch (error) {
        lastError = error;
        const status = error?.status || error?.code || 0;

        if ((status === 503 || status === 429) && attempt < maxAttempts) {
          const delay = 1500 * attempt;
          console.warn(`⚠️ Язык ${modelName} retry ${attempt}/${maxAttempts} через ${delay}ms (status ${status})`);
          await new Promise(r => setTimeout(r, delay));
          continue;
        }
        console.warn(`❌ Язык ${modelName} не удалось: ${error.message}`);
        break;
      }
    }
  }

  console.error('❌ Не удалось определить язык, продолжаем без пометки');
  return { isRussian: false, confidence: 0, reason: 'detector failed' };
}

// ============ COMPARE WITH TEMPLATE ============
async function compareWithTemplate(imageBuffers, templateData, category = 'horse') {
  const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

  const buffers = Array.isArray(imageBuffers) ? imageBuffers : [imageBuffers];

  // ✅ Нормализация слотов мутаций: любое N/N или N/M → N/4
  const normalizeSlots = (slots) => {
    if (!slots) return null;
    const m = String(slots).match(/(\d+)\s*\/\s*\d+/);
    if (!m) return String(slots).trim();
    return `${m[1]}/4`;
  };

  const templateSlotsNormalized = normalizeSlots(templateData.mutationSlots);

  // ✅ Не сравниваем поля, которые продавец не указал (—, null, '', 'нет')
  const templateSpecies = templateData.species && templateData.species !== '—' ? templateData.species : null;
  const templateGender = templateData.gender && templateData.gender !== '—' ? templateData.gender : null;
  const templateSize = templateData.size && templateData.size !== '—' ? templateData.size : null;
  const templateFertility = templateData.fertility && templateData.fertility !== '—' ? templateData.fertility : null;
  const templateElder = templateData.elder && templateData.elder !== '—' ? templateData.elder : null;
  const templateWings = templateData.wings && templateData.wings !== '—' && templateData.wings !== 'нет' ? templateData.wings : null;
  const templateMutations = templateData.mutations && templateData.mutations !== '—' && templateData.mutations !== 'нет' ? templateData.mutations : null;

  let prompt;

  if (category === 'horse') {
    prompt = `
Ты — СТРОГИЙ модератор аукциона лошадей в игре Horse Life.
Тебе дано ${buffers.length} скриншот(ов). Скриншоты УЖЕ проверены — они на английском.
Найди ВСЕ расхождения между фото и шаблоном продавца.

ШАБЛОН ПРОДАВЦА (некоторые поля могут быть пустыми — их НЕ нужно проверять):
- Вид (SPECIES): ${templateSpecies || 'НЕ УКАЗАНО — не проверяй'}
- Пол (GENDER): ${templateGender || 'НЕ УКАЗАНО — не проверяй'}
- Размер (SIZE): ${templateSize || 'НЕ УКАЗАНО — не проверяй'}
- Фертильность (INFERTILE): ${templateFertility || 'НЕ УКАЗАНО — не проверяй'}
- Элдер (ELDER): ${templateElder || 'НЕ УКАЗАНО — не проверяй'}
- Крылья (WINGS): ${templateWings || 'НЕ УКАЗАНО — не проверяй'}
- Слоты мутаций: ${templateSlotsNormalized || 'НЕ УКАЗАНО — не проверяй'}
- Мутации: ${templateMutations || 'НЕ УКАЗАНО — не проверяй'}

КРИТИЧЕСКИ ВАЖНЫЕ ПРАВИЛА:

1. SPECIES: русское ↔ английское = СОВПАДАЕТ (ГАРГУЛЬЯ = GARGOYLE, ЕДИНОРОГ = UNICORN).

2. GENDER: МУЖСКОЙ = MALE, ЖЕНСКИЙ = FEMALE.

3. SIZE: сравнивай только первое слово до скобок. "DRAFT (ПРОЕКТ)" → "DRAFT".

4. Fertility: ДА → на фото НЕТ INFERTILE; НЕТ → на фото ЕСТЬ INFERTILE.

5. Elder: 
   - Если в шаблоне "да" → на фото должно быть ELDER или AGE: ELDER.
   - Если в шаблоне "нет" → на фото НЕ должно быть ELDER.
   - Если в шаблоне НЕ УКАЗАНО → игнорируй этот параметр, не считай расхождением.

6. Wings: если указаны — должны быть на фото. Если НЕТ → на фото не должно быть.

7. СЛОТЫ МУТАЦИЙ — ОСОБОЕ ПРАВИЛО:
   - Знаменатель ВСЕГДА приводится к 4.
   - Если в шаблоне "3/4", а на фото "3/3" → это ОДИНАКОВО, расхождения НЕТ.
   - Если в шаблоне "2/4", а на фото "2/2" → это ОДИНАКОВО, расхождения НЕТ.
   - Сравнивай ТОЛЬКО ЧИСЛИТЕЛЬ (число слева от "/").
   - Пример: "0/1" = "0/4" = СОВПАДАЕТ, "3/3" = "3/4" = СОВПАДАЕТ, "2/4" ≠ "3/4" = РАСХОЖДЕНИЕ.

8. Mutations: каждая мутация из шаблона ДОЛЖНА быть на фото. Если чего-то нет — расхождение.

9. Если поле в шаблоне НЕ УКАЗАНО (—, null, пусто) — НЕ считай это расхождением. Просто пропусти.

Если не уверен — считай, что расхождение ЕСТЬ (кроме случая #9).

Верни СТРОГО JSON:
{
  "matches": true | false,
  "errors": ["...", "..."]
}
`;
  } else if (category === 'accessory') {
    prompt = `
Ты — СТРОГИЙ модератор аукциона аксессуаров в игре Horse Life.
Тебе дано ${buffers.length} скриншот(ов). Найди ВСЕ расхождения с шаблоном.

ШАБЛОН ПРОДАВЦА (пустые поля НЕ проверяй):
- Название: ${templateData.name || 'НЕ УКАЗАНО — не проверяй'}
- Тип: ${templateData.accessoryType || 'НЕ УКАЗАНО — не проверяй'}
- Тема: ${templateData.theme || 'НЕ УКАЗАНО — не проверяй'}
- Количество: ${templateData.quantity || 'НЕ УКАЗАНО — не проверяй'}

ПРАВИЛА:
1. Название должно совпадать (регистр не важен).
2. Тип должен совпадать, если указан.
3. Тема должна совпадать, если указана.
4. Количество должно совпадать, если указано.

Верни СТРОГО JSON:
{
  "matches": true | false,
  "errors": ["...", "..."]
}
`;
  } else {
    prompt = `
Ты — СТРОГИЙ модератор аукциона зелий в игре Horse Life.
Тебе дано ${buffers.length} скриншот(ов). Найди ВСЕ расхождения с шаблоном.

ШАБЛОН ПРОДАВЦА (пустые поля НЕ проверяй):
- Название: ${templateData.name || 'НЕ УКАЗАНО — не проверяй'}
- Количество: ${templateData.quantity || 'НЕ УКАЗАНО — не проверяй'}

ПРАВИЛА:
1. Название должно совпадать (регистр не важен).
2. Количество должно совпадать, если указано.

Верни СТРОГО JSON:
{
  "matches": true | false,
  "errors": ["...", "..."]
}
`;
  }

  const parts = [{ text: prompt }];
  for (const buf of buffers) {
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: buf.toString('base64') } });
  }

  const payload = {
    contents: [{ role: 'user', parts }],
    config: { responseMimeType: 'application/json', temperature: 0.0 }
  };

  let lastError;
  for (const modelName of VERIFY_MODELS) {
    const maxAttempts = 2;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await ai.models.generateContent({ ...payload, model: modelName });
        const text = response.text || '';
        const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const data = JSON.parse(clean);

        let errors = Array.isArray(data.errors) ? data.errors : [];

        errors = errors.filter(err => {
          const lower = err.toLowerCase();

          // Фильтр ложных ошибок на слоты мутаций: N/N vs N/4 — это не ошибка
          if (lower.includes('слот') && lower.includes('мутаци')) {
            const numbers = err.match(/(\d+)\s*\/\s*\d+/g);
            if (numbers && numbers.length >= 2) {
              const numerators = numbers.map(n => parseInt(n.split('/')[0]));
              if (numerators[0] === numerators[1]) return false;
            }
          }

          // Фильтр ложных ошибок на elder: шаблон не указан → не считаем ошибкой
          if (lower.includes('элдер') || lower.includes('elder')) {
            if (!templateElder) return false;
          }

          // Фильтр ложных ошибок на fertility: шаблон не указан → не считаем
          if (lower.includes('фертильность') || lower.includes('fertility')) {
            if (!templateFertility) return false;
          }

          // Фильтр ложных ошибок на вид, пол, размер: если шаблон пустой — игнорируем
          if (lower.includes('вид') || lower.includes('species')) {
            if (!templateSpecies) return false;
          }
          if (lower.includes('пол') || lower.includes('gender')) {
            if (!templateGender) return false;
          }
          if (lower.includes('размер') || lower.includes('size')) {
            if (!templateSize) return false;
          }

          return true;
        });

        const matches = errors.length === 0;

        console.log(`✅ Проверка успешна с ${modelName} — matches: ${matches}, errors: ${errors.length}`);

        return { matches, errors };
      } catch (error) {
        lastError = error;
        const status = error?.status || error?.code || 0;

        if ((status === 503 || status === 429) && attempt < maxAttempts) {
          const delay = 1500 * attempt;
          console.warn(`⚠️ Проверка ${modelName} retry ${attempt}/${maxAttempts} через ${delay}ms (status ${status})`);
          await new Promise(r => setTimeout(r, delay));
          continue;
        }
        console.warn(`❌ Проверка ${modelName} не удалась: ${error.message}`);
        break;
      }
    }
  }

  console.error('❌ Проверка: все попытки исчерпаны');
  throw lastError;
}

// ============ RUN VERIFICATION ============
async function runVerification(ctx, draft, waitMsgId) {
  try {
    const paramPhotos = draft.data.paramPhotos || [];
    if (paramPhotos.length === 0) {
      throw new Error('Нет фото параметров для проверки');
    }

    console.log(`⏳ Проверка: загрузка ${paramPhotos.length} фото`);

    const imageBuffers = [];
    for (const fileId of paramPhotos) {
      const fileLink = await ctx.telegram.getFileLink(fileId);
      const response = await axios.get(fileLink.href, { responseType: 'arraybuffer' });
      imageBuffers.push(Buffer.from(response.data));
    }

    // ШАГ 1: Проверка языка интерфейса
    console.log('🌐 Шаг 1: определение языка');
    const langResult = await checkLanguage(imageBuffers);

    if (langResult.isRussian) {
      console.log('🚫 Обнаружен русский интерфейс — проверка отменена');

      await ctx.telegram.editMessageText(
        config.ADMIN_CHAT_ID,
        waitMsgId,
        null,
        `🚫 *Скриншот на русском языке!*\n\n` +
        `Проверка не запускается для скриншотов с русским интерфейсом игры.\n\n` +
        `Продавцу отправлено требование загрузить английский скриншот.`,
        { parse_mode: 'Markdown' }
      );

      draft.status = 'needs_revision';
      draft.revisionComment = 'Скриншот на русском языке';
      draft.verificationStatus = 'rejected';
      draft.verificationErrors = ['Скриншот на русском языке — не проверяется.'];
      draft.verificationCheckedAt = new Date();
      await draft.save();

      try {
        await ctx.telegram.sendMessage(
          draft.userId,
          `🚫 *Скриншоты на русском языке не проверяются!*\n\n` +
          `Модерация принимает ТОЛЬКО скриншоты с АНГЛИЙСКИМ интерфейсом игры.\n\n` +
          `*Как исправить:*\n` +
          `1. Зайдите в игру\n` +
          `2. Откройте настройки (⚙️)\n` +
          `3. Смените язык интерфейса на English\n` +
          `4. Сделайте новые скриншоты окна Info\n` +
          `5. Загрузите их заново через «✏️ Исправить»\n\n` +
          `Скриншоты с русским текстом не проверяются.`,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('✏️ Исправить', `fix_draft_${draft._id}`)]
            ])
          }
        );
      } catch (e) {
        console.error('Failed to notify user (russian):', e.message);
      }

      const keyboardMsg = await ctx.telegram.sendMessage(
        config.ADMIN_CHAT_ID,
        '⚠️ Продавцу отправлено требование загрузить английский скриншот. Если хотите — можете отклонить/одобрить вручную:',
        keyboards.adminModerationKeyboard(draft._id)
      );
      await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
      return;
    }

    // ШАГ 2: Сверка данных с шаблоном
    console.log('✅ Английский интерфейс подтверждён — полная проверка');

    let result;
    try {
      result = await compareWithTemplate(imageBuffers, draft.data, draft.category);
    } catch (compareError) {
      console.error('❌ Все модели проверки недоступны:', compareError.message);

      await ctx.telegram.editMessageText(
        config.ADMIN_CHAT_ID,
        waitMsgId,
        null,
        `⚠️ *Проверка временно недоступна.*\n\n` +
        `Автоматическая проверка не смогла обработать фото (модели перегружены).\n\n` +
        `Проверьте вручную через кнопки ниже.`,
        { parse_mode: 'Markdown' }
      );

      const keyboardMsg = await ctx.telegram.sendMessage(
        config.ADMIN_CHAT_ID,
        'Действия модерации:',
        keyboards.adminModerationKeyboard(draft._id)
      );
      await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
      return;
    }

    if (result.matches) {
      const settings = await settingsService.get();
      const isAutoMode = settings.publishMode === 'auto';

      await ctx.telegram.editMessageText(
        config.ADMIN_CHAT_ID,
        waitMsgId,
        null,
        isAutoMode
          ? '✅ *Проверка пройдена!*\n\nДанные с фото совпадают с шаблоном.\n🚀 Публикую в канал...'
          : '✅ *Проверка пройдена!*\n\nДанные с фото совпадают с шаблоном.\n👮 Ожидайте ручной модерации.',
        { parse_mode: 'Markdown' }
      );

      if (isAutoMode) {
        try {
          const auction = await auctionService.approveAuction(draft._id, 0);

          await ctx.telegram.sendMessage(
            config.ADMIN_CHAT_ID,
            `✅ *Аукцион автоматически опубликован!*\n\n[🔗 Перейти к посту](${auction.channelPostUrl || ''})`,
            { parse_mode: 'Markdown', disable_web_page_preview: true }
          );

          try {
            await ctx.telegram.sendMessage(
              draft.userId,
              `✅ Ваш аукцион прошёл проверку и опубликован на канале!\n\n${auction.channelPostUrl || ''}`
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

      const keyboardMsg = await ctx.telegram.sendMessage(
        config.ADMIN_CHAT_ID,
        'Действия модерации:',
        keyboards.adminModerationKeyboard(draft._id)
      );
      await AuctionDraft.findByIdAndUpdate(draft._id, {
        adminKeyboardMsgId: keyboardMsg.message_id,
        verificationStatus: 'approved',
        verificationErrors: [],
        verificationCheckedAt: new Date()
      });

      try {
        await ctx.telegram.sendMessage(
          draft.userId,
          '✅ Ваш аукцион прошёл проверку! Ожидайте финального одобрения администратора.'
        );
      } catch (e) {}

    } else {
      await ctx.telegram.editMessageText(
        config.ADMIN_CHAT_ID,
        waitMsgId,
        null,
        `❌ *Проверка НЕ пройдена!*\n\nНайдены расхождения:\n${result.errors.map(e => '• ' + e).join('\n')}`,
        { parse_mode: 'Markdown' }
      );

      draft.status = 'needs_revision';
      draft.revisionComment = result.errors.join('\n');
      draft.verificationStatus = 'rejected';
      draft.verificationErrors = result.errors;
      draft.verificationCheckedAt = new Date();
      await draft.save();

      try {
        await ctx.telegram.sendMessage(
          draft.userId,
          `❌ *Ваш аукцион не прошёл проверку*\n\n` +
          `Найдены расхождения:\n\n${result.errors.map(e => '• ' + e).join('\n')}\n\n` +
          `Исправьте шаблон и отправьте заново.`,
          {
            parse_mode: 'Markdown',
            ...Markup.inlineKeyboard([
              [Markup.button.callback('✏️ Исправить', `fix_draft_${draft._id}`)]
            ])
          }
        );
      } catch (e) {
        console.error('Failed to notify user:', e.message);
      }

      const keyboardMsg = await ctx.telegram.sendMessage(
        config.ADMIN_CHAT_ID,
        '⚠️ Черновик отправлен продавцу на исправление. Если хотите — можете отклонить/одобрить вручную:',
        keyboards.adminModerationKeyboard(draft._id)
      );
      await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
    }

  } catch (err) {
    console.error('Verification error (outer):', err?.message || err);

    try {
      await ctx.telegram.editMessageText(
        config.ADMIN_CHAT_ID,
        waitMsgId,
        null,
        `⚠️ Проверка не удалась.\n\nПроверьте вручную через кнопки модерации ниже.`,
        { parse_mode: 'Markdown' }
      );
    } catch (e) {}

    const keyboardMsg = await ctx.telegram.sendMessage(
      config.ADMIN_CHAT_ID,
      'Действия модерации:',
      keyboards.adminModerationKeyboard(draft._id)
    );
    await AuctionDraft.findByIdAndUpdate(draft._id, { adminKeyboardMsgId: keyboardMsg.message_id });
  }
}

module.exports = {
  VERIFY_MODELS,
  checkLanguage,
  compareWithTemplate,
  runVerification
};
