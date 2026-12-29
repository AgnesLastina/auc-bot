require('dotenv').config();

const { GoogleGenAI } = require('@google/genai');
const axios = require('axios');
const { SocksProxyAgent } = require('socks-proxy-agent');
const logger = require('../utils/logger');

// ============ НАСТРОЙКИ ТАЙМАУТОВ ============
const ATTEMPT_TIMEOUT_MS = parseInt(process.env.OCR_ATTEMPT_TIMEOUT_MS || '45000', 10); // 45 сек на модель
const TOTAL_OCR_TIMEOUT_MS = parseInt(process.env.OCR_TOTAL_TIMEOUT_MS || '120000', 10); // 120 сек на весь OCR
const DOWNLOAD_TIMEOUT_MS = parseInt(process.env.OCR_DOWNLOAD_TIMEOUT_MS || '20000', 10); // 20 сек на скачивание

// ============ GEMINI SETUP ============
const gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

// Порядок оставили как был (для логов/приоритета при равном времени),
// но теперь ВСЕ модели запускаются параллельно.
const GEMINI_MODELS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.6-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-3.6-pro'
];

// ============ NVIDIA NIM SETUP ============
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY || null;
const NVIDIA_BASE_URL = 'https://integrate.api.nvidia.com/v1';

const NVIDIA_MODELS = [
  'nvidia/cosmos3-nano-reasoner',
  'meta/llama-3.2-90b-vision-instruct',
  'microsoft/phi-3.5-vision-instruct',
  'meta/llama-3.2-11b-vision-instruct'
];

// ============ PROXY ============
const PROXY_URL = process.env.PROXY_URL || null;

let axiosInstance = axios;
if (PROXY_URL) {
  try {
    const agent = new SocksProxyAgent(PROXY_URL);
    axiosInstance = axios.create({
      timeout: 60000,
      httpAgent: agent,
      httpsAgent: agent,
      proxy: false
    });
    console.log(`🌐 OCR axios using proxy: ${PROXY_URL.replace(/\/\/.*@/, '//***@')}`);
  } catch (e) {
    console.error('⚠️ Invalid PROXY_URL for axios:', e.message);
  }
} else {
  console.log('🌐 OCR axios without proxy');
}

// ============ УТИЛИТЫ ============
function withTimeout(promise, ms, label = 'operation') {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label} timeout after ${ms}ms`);
      err.code = 'OCR_TIMEOUT';
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function elapsed(start) {
  return `${Date.now() - start}ms`;
}

// ============ DOWNLOAD ============
async function downloadImage(telegram, fileId) {
  const start = Date.now();
  const link = await withTimeout(
    telegram.getFileLink(fileId),
    DOWNLOAD_TIMEOUT_MS,
    'getFileLink'
  );
  console.log('OCR: downloading from', link.href.replace(/bot[^/]+/, 'bot***'));

  const response = await withTimeout(
    axiosInstance.get(link.href, { responseType: 'arraybuffer', timeout: DOWNLOAD_TIMEOUT_MS }),
    DOWNLOAD_TIMEOUT_MS + 2000,
    'downloadImage'
  );

  const buffer = Buffer.from(response.data);
  console.log(`OCR: downloaded ${buffer.length} bytes (${elapsed(start)})`);
  return buffer;
}

async function downloadImages(telegram, fileIds) {
  // Параллельно скачиваем все фото — быстрее
  const buffers = await Promise.all(fileIds.map(id => downloadImage(telegram, id)));
  return buffers;
}

// ============ GEMINI CALL (одна модель, с ретраями) ============
async function tryGeminiModel(payload, modelName, maxAttempts = 2) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await gemini.models.generateContent({ ...payload, model: modelName });
    } catch (error) {
      lastError = error;
      const status = error?.status || error?.code || 0;
      if ((status === 503 || status === 429) && attempt < maxAttempts) {
        const delay = 1500 * attempt;
        logger.warn(`Gemini ${modelName} retry ${attempt}/${maxAttempts} after ${delay}ms (status ${status})`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

// ============ GEMINI RACE ============
// Запускает ВСЕ модели параллельно.
// Возвращает первый валидный ответ (прошедший validator) или бросает ошибку.
async function callGeminiRace(payload, validator) {
  const start = Date.now();
  let resolved = false;

  const tasks = GEMINI_MODELS.map(async (modelName) => {
    const modelStart = Date.now();
    try {
      const response = await withTimeout(
        tryGeminiModel(payload, modelName, 2),
        ATTEMPT_TIMEOUT_MS,
        `Gemini ${modelName}`
      );

      const text = response?.text || '';
      if (!text) throw new Error('empty response');

      // Проверяем, что это валидный JSON и он проходит validator (если задан)
      const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(clean);
      if (validator && !validator(parsed)) {
        throw new Error('validator rejected response');
      }

      if (!resolved) {
        resolved = true;
        logger.info(`🏆 Gemini WINNER: ${modelName} (${elapsed(modelStart)}, total ${elapsed(start)})`);
      }
      return { provider: 'gemini', model: modelName, response, parsed };
    } catch (error) {
      const status = error?.status || error?.code || 0;
      logger.warn(`Gemini ${modelName} failed (${elapsed(modelStart)}, status ${status}): ${error.message}`);
      throw error;
    }
  });

  try {
    return await Promise.any(tasks);
  } catch (aggregateError) {
    // Все модели упали
    const errors = aggregateError?.errors || [];
    const summary = errors.map(e => e.message).join('; ');
    logger.error(`Gemini race: all models failed. ${summary}`);
    throw new Error(`GEMINI_ALL_FAILED: ${summary}`);
  }
}

// ============ NVIDIA CALL (одна модель, с ретраями) ============
async function tryNvidiaModel(messages, modelName, maxAttempts = 2, abortSignal = null) {
  let lastError;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const response = await axiosInstance.post(
        `${NVIDIA_BASE_URL}/chat/completions`,
        {
          model: modelName,
          messages: messages,
          max_tokens: 2048,
          temperature: 0.1,
          top_p: 0.9
        },
        {
          headers: {
            'Authorization': `Bearer ${NVIDIA_API_KEY}`,
            'Content-Type': 'application/json',
            'Accept': 'application/json'
          },
          timeout: ATTEMPT_TIMEOUT_MS,
          signal: abortSignal || undefined
        }
      );

      return response.data.choices[0].message.content;
    } catch (error) {
      lastError = error;
      const status = error?.response?.status || 0;
      const detail = error?.response?.data?.detail || error?.response?.data?.error?.message || error.message;
      if ((status === 429 || status === 503 || status === 500) && attempt < maxAttempts) {
        const delay = 1500 * attempt;
        logger.warn(`NVIDIA ${modelName} retry ${attempt}/${maxAttempts} after ${delay}ms (status ${status}: ${detail})`);
        await new Promise(r => setTimeout(r, delay));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

// ============ NVIDIA RACE ============
async function callNvidiaRace(messages, validator) {
  if (!NVIDIA_API_KEY) {
    throw new Error('NVIDIA_API_KEY is not set');
  }

  const start = Date.now();
  let resolved = false;
  const controllers = [];

  const tasks = NVIDIA_MODELS.map(async (modelName) => {
    const modelStart = Date.now();
    const controller = new AbortController();
    controllers.push(controller);

    try {
      const text = await withTimeout(
        tryNvidiaModel(messages, modelName, 2, controller.signal),
        ATTEMPT_TIMEOUT_MS,
        `NVIDIA ${modelName}`
      );

      if (!text) throw new Error('empty response');

      const clean = text.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
      const parsed = JSON.parse(clean);
      if (validator && !validator(parsed)) {
        throw new Error('validator rejected response');
      }

      if (!resolved) {
        resolved = true;
        logger.info(`🏆 NVIDIA WINNER: ${modelName} (${elapsed(modelStart)}, total ${elapsed(start)})`);
        // Отменяем остальные запросы
        for (const c of controllers) {
          if (!c.signal.aborted && c !== controller) {
            try { c.abort(); } catch (e) {}
          }
        }
      }
      return { provider: 'nvidia', model: modelName, text, parsed };
    } catch (error) {
      const status = error?.response?.status || 0;
      const detail = error?.response?.data?.detail || error?.response?.data?.error?.message || error.message;
      logger.warn(`NVIDIA ${modelName} failed (${elapsed(modelStart)}, status ${status}): ${detail}`);
      throw error;
    }
  });

  try {
    return await Promise.any(tasks);
  } catch (aggregateError) {
    const errors = aggregateError?.errors || [];
    const summary = errors.map(e => e.message).join('; ');
    logger.error(`NVIDIA race: all models failed. ${summary}`);
    throw new Error(`NVIDIA_ALL_FAILED: ${summary}`);
  }
}

// ============ BUILD MESSAGES ============
function buildNvidiaMessages(prompt, base64Images) {
  const content = [{ type: 'text', text: prompt }];
  for (const b64 of base64Images) {
    content.push({
      type: 'image_url',
      image_url: { url: `data:image/jpeg;base64,${b64}` }
    });
  }
  return [{ role: 'user', content }];
}

function buildGeminiPayload(prompt, base64Images) {
  const parts = [{ text: prompt }];
  for (const b64 of base64Images) {
    parts.push({ inlineData: { mimeType: 'image/jpeg', data: b64 } });
  }
  return {
    contents: [{ role: 'user', parts }],
    config: { responseMimeType: 'application/json', temperature: 0.1 }
  };
}

// ============ VALIDATOR ============
// Проверяем, что ответ — объект с хотя бы одним ожидаемым полем.
// Это отсекает пустые/битые ответы, чтобы race не «выиграл» мусор.
function makeValidator(category) {
  return (parsed) => {
    if (!parsed || typeof parsed !== 'object') return false;
    if (category === 'horse') {
      return !!(parsed.species || parsed.gender || parsed.size);
    }
    if (category === 'accessory') {
      return !!(parsed.name || parsed.accessoryType);
    }
    return !!(parsed.name);
  };
}

// ============ UNIVERSAL OCR ============
async function extractAllData(imageBuffers, category = 'horse') {
  const buffers = Array.isArray(imageBuffers) ? imageBuffers : [imageBuffers];
  const base64Images = buffers.map(b => b.toString('base64'));

  const startedAt = Date.now();

  let prompt;

  if (category === 'horse') {
    prompt = `
Ты — OCR-парсер игрового интерфейса Horse Life.
На ${buffers.length} скриншоте(ах) — окна Info и/или Mutations лошади. Смотри ВСЕ фото вместе, ищи данные на любом из них.

Найди поля:
- SPECIES (вид лошади, например SERAPH, GARGOYLE)
- GENDER (пол: MALE или FEMALE)
- SIZE (размер: DRAFT, NORMAL, GIANT и т.д.)
- INFERTILE (если есть в BUFFS — фертильность = "нет", иначе "да")
- ELDER (если есть в BUFFS или AGE: ELDER — элдер = "да", иначе "нет")
- BUFFS — разбей на группы:
  * WINGS (крылья) — если в названии есть WING или WINGS
  * MUTATIONS (мутации) — всё остальное, где тип "Mutation"
- Счётчик мутаций N/N — в правом верхнем углу блока MUTATIONS (например 3/3, 0/4, 2/4)

Верни СТРОГО JSON без markdown:
{
  "species": "SERAPH",
  "gender": "MALE",
  "size": "DRAFT",
  "fertility": "да",
  "elder": "нет",
  "wings": "DIVINE WINGS",
  "mutations": ["GIGANTISM", "POWERFUL LUNGS"],
  "mutationSlots": "3/4"
}

Если поле не найдено на всех фото вместе — верни null или пустой массив.
Если счётчик слотов показан как N/N — верни ЧИСЛИТЕЛЬ и /4 (правило игры): "3/3" → "3/4", "0/1" → "0/4".
    `;
  } else if (category === 'accessory') {
    prompt = `
Ты — OCR-парсер игрового интерфейса Horse Life.
На ${buffers.length} скриншоте(ах) — информация об аксессуаре. Смотри ВСЕ фото вместе.

Найди поля:
- NAME (название аксессуара, например COWBOY HAT, WITCH HAT)
- TYPE (тип: Шляпа, Голова, Рот, Седло, Ноги, Хвост, Эффекты)
- THEME (тема, если указана: AMBER, GALAXY, SAKURA и т.д.)
- QUANTITY (количество, если видно)
- BUFFS / свойства (если есть)

Верни СТРОГО JSON без markdown:
{
  "name": "COWBOY HAT",
  "accessoryType": "Шляпа",
  "theme": "GALAXY",
  "quantity": 1
}

Если поле не найдено — верни null.
    `;
  } else {
    prompt = `
Ты — OCR-парсер игрового интерфейса Horse Life.
На ${buffers.length} скриншоте(ах) — информация о зелье. Смотри ВСЕ фото вместе.

Найди поля:
- NAME (название зелья, например MUTATION POTION, GROWTH POTION, ALIEN WING POTION)
- QUANTITY (количество, если видно)
- TYPE (категория, если видно: Разведение, Характеристики, Крылья, Мутации, Глаза)

Верни СТРОГО JSON без markdown:
{
  "name": "MUTATION POTION",
  "quantity": 1,
  "potionType": "Мутации"
}

Если поле не найдено — верни null.
    `;
  }

  const validator = makeValidator(category);
  let rawText = null;
  let parsedData = null;
  let provider = null;

  // 1. Пробуем Gemini (параллельная гонка моделей)
  try {
    const payload = buildGeminiPayload(prompt, base64Images);
    const result = await callGeminiRace(payload, validator);
    rawText = result.response.text;
    parsedData = result.parsed;
    provider = `gemini:${result.model}`;
  } catch (geminiError) {
    logger.warn(`Gemini failed entirely: ${geminiError.message}`);

    // 2. Пробуем NVIDIA (параллельная гонка моделей)
    try {
      const messages = buildNvidiaMessages(prompt, base64Images);
      const result = await callNvidiaRace(messages, validator);
      rawText = result.text;
      parsedData = result.parsed;
      provider = `nvidia:${result.model}`;
    } catch (nvidiaError) {
      logger.error(`NVIDIA failed entirely: ${nvidiaError.message}`);
      throw new Error('OCR_ERROR');
    }
  }

  console.log(`=== OCR RAW (${provider}) ===`);
  console.log(rawText);
  console.log('===============');

  // Общий таймаут на весь OCR (страховка)
  if (Date.now() - startedAt > TOTAL_OCR_TIMEOUT_MS) {
    logger.warn(`OCR total time exceeded ${TOTAL_OCR_TIMEOUT_MS}ms, but we have a response — returning it`);
  }

  try {
    const data = parsedData;

    if (category === 'horse') {
      let wings = data.wings || null;
      let mutations = Array.isArray(data.mutations) ? data.mutations : [];
      const wingsFromMutations = mutations.filter(m => /wing/i.test(m));
      const cleanMutations = mutations.filter(m => !/wing/i.test(m));
      if (wingsFromMutations.length > 0) wings = wingsFromMutations.join(', ');

      let slots = data.mutationSlots || null;
      if (slots && typeof slots === 'string' && slots.includes('/')) {
        const numerator = slots.split('/')[0].trim();
        slots = `${numerator}/4`;
      }

      return {
        species: data.species || null,
        gender: data.gender === 'MALE' ? 'мужской' : data.gender === 'FEMALE' ? 'женский' : (data.gender || null),
        size: data.size || null,
        fertility: data.fertility || 'да',
        elder: data.elder || 'нет',
        wings: wings || 'нет',
        mutations: cleanMutations.length > 0 ? cleanMutations.join(', ') : 'нет',
        mutationSlots: slots
      };
    } else if (category === 'accessory') {
      return {
        name: data.name || null,
        accessoryType: data.accessoryType || null,
        theme: data.theme || null,
        quantity: data.quantity || null
      };
    } else {
      return {
        name: data.name || null,
        quantity: data.quantity || null,
        potionType: data.potionType || null
      };
    }
  } catch (parseError) {
    logger.error('OCR parse error:', parseError.message);
    console.error('Raw text that failed to parse:', rawText);
    throw new Error('OCR_ERROR');
  }
}

// ============ СОВМЕСТИМОСТЬ ============
async function extractHorseData(imageBuffer) {
  return extractAllData([imageBuffer], 'horse');
}

async function extractMutationSlots(imageBuffer) {
  const data = await extractAllData([imageBuffer], 'horse');
  return { mutationSlots: data.mutationSlots };
}

module.exports = {
  extractAllData,
  extractHorseData,
  extractMutationSlots,
  downloadImage,
  downloadImages,
  // Экспортируем для тестов/настройки
  ATTEMPT_TIMEOUT_MS,
  TOTAL_OCR_TIMEOUT_MS,
  DOWNLOAD_TIMEOUT_MS
};
