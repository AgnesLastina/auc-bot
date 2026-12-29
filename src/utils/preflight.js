// src/utils/preflight.js
// Проверка синтаксиса JS-файлов перед require().
// Показывает файл, строку, колонку и фрагмент кода с подсветкой.

const fs = require('fs');
const path = require('path');
const vm = require('vm');

function color(code, text) {
  // ANSI-цвета, если терминал поддерживает; иначе — без цвета
  const enabled = process.stdout.isTTY && !process.env.NO_COLOR;
  if (!enabled) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

function parseStackLocation(err) {
  // err.stack содержит строки вида:
  //   at Object.<anonymous> (/path/file.js:42:3)
  //   at /path/file.js:42:3
  //   /path/file.js:42
  const stack = err.stack || '';
  const re = /([^\s()]+\.js):(\d+)(?::(\d+))?/g;
  let m;
  while ((m = re.exec(stack)) !== null) {
    return {
      file: m[1],
      line: parseInt(m[2], 10),
      column: m[3] ? parseInt(m[3], 10) : 1
    };
  }
  return null;
}

function formatSnippet(filePath, line, column) {
  try {
    const src = fs.readFileSync(filePath, 'utf8');
    const lines = src.split(/\r?\n/);
    const idx = Math.max(0, line - 1);
    const from = Math.max(0, idx - 2);
    const to = Math.min(lines.length - 1, idx + 2);

    const out = [];
    const gutterWidth = String(to + 1).length;

    for (let i = from; i <= to; i++) {
      const num = String(i + 1).padStart(gutterWidth, ' ');
      const marker = i === idx ? color('31', '▶') : ' ';
      const text = lines[i] ?? '';
      out.push(`${marker} ${num} | ${text}`);
      if (i === idx) {
        const caretPos = Math.max(0, (column || 1) - 1);
        const caretLine = ' '.repeat(gutterWidth) + '   | ' + ' '.repeat(caretPos) + color('31', '^');
        out.push(caretLine);
      }
    }
    return out.join('\n');
  } catch (e) {
    return '(не удалось прочитать файл для фрагмента)';
  }
}

function hintFor(err) {
  const msg = err.message || '';
  if (msg.includes('Unexpected token \'}\'')) return 'лишняя закрывающая скобка } или пропущена открывающая {';
  if (msg.includes('Unexpected token \'{\'')) return 'лишняя открывающая скобка { или пропущена закрывающая }';
  if (msg.includes('Unexpected end of input')) return 'не хватает закрывающей скобки } / ) / ] в конце файла';
  if (msg.includes('Unexpected token \')\'')) return 'лишняя закрывающая скобка ) или пропущена открывающая (';
  if (msg.includes('Unexpected token \'(\'')) return 'лишняя открывающая скобка ( или пропущена закрывающая )';
  if (msg.includes('Unexpected identifier')) return 'пропущена запятая, скобка или оператор';
  if (msg.includes('Unexpected string')) return 'пропущена запятая или оператор перед строкой';
  if (msg.includes('Unexpected number')) return 'пропущена запятая или оператор перед числом';
  if (msg.includes('missing ) after argument list')) return 'не хватает закрывающей ) в вызове функции';
  if (msg.includes('Invalid or unexpected token')) return 'недопустимый символ (часто — невидимый символ, BOM или кириллица в коде)';
  return '';
}

/**
 * Проверяет синтаксис файла. Возвращает { ok: true } или { ok: false, message }.
 * Не бросает исключение.
 */
function preflightCheck(filePath) {
  const abs = path.resolve(filePath);
  if (!fs.existsSync(abs)) {
    return { ok: false, message: `файл не найден: ${abs}` };
  }

  let code;
  try {
    code = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return { ok: false, message: `не удалось прочитать файл: ${e.message}` };
  }

  // Убираем BOM, если есть
  if (code.charCodeAt(0) === 0xFEFF) code = code.slice(1);

  try {
    // Компилируем, но не выполняем — только проверка синтаксиса
    new vm.Script(code, { filename: abs });
    return { ok: true };
  } catch (err) {
    const loc = parseStackLocation(err);
    const line = loc?.line || 1;
    const column = loc?.column || 1;
    const snippet = formatSnippet(abs, line, column);
    const hint = hintFor(err);

    const rel = path.relative(process.cwd(), abs);
    const msg =
      `${color('31', '❌')} ${color('1', rel)}: ${err.message}\n` +
      `   ${color('31', `строка ${line}, колонка ${column}`)}\n` +
      `${snippet}\n` +
      (hint ? `   ${color('33', '⬆ ' + hint)}\n` : '');

    return { ok: false, message: msg };
  }
}

/**
 * Проверяет и подключает модуль. Если синтаксис битый — печатает ошибку и возвращает null.
 * Использование:
 *   const mod = safeRequire('./bot/handlers/callback/mutations');
 */
function safeRequire(modulePath) {
  let resolved;
  try {
    resolved = require.resolve(modulePath);
  } catch (e) {
    // Модуль может быть папкой (index.js) — попробуем найти index.js
    try {
      resolved = require.resolve(path.join(modulePath, 'index.js'));
    } catch (e2) {
      console.error(`❌ Не найден модуль: ${modulePath}`);
      return null;
    }
  }

  const check = preflightCheck(resolved);
  if (!check.ok) {
    console.error(check.message);
    return null;
  }

  try {
    return require(resolved);
  } catch (e) {
    // Ошибка уже не синтаксическая (например, циклический импорт или runtime при загрузке)
    console.error(`❌ ${path.relative(process.cwd(), resolved)}: ${e.message}`);
    if (e.stack) {
      const loc = parseStackLocation(e);
      if (loc) console.error(`   ${color('31', `строка ${loc.line}, колонка ${loc.column}`)}`);
    }
    return null;
  }
}

/**
 * Проверяет все .js файлы в папке (рекурсивно) и печатает отчёт.
 * Возвращает true, если все ок.
 */
function preflightCheckDir(dir) {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs)) {
    console.error(`❌ Папка не найдена: ${abs}`);
    return false;
  }

  const files = [];
  (function walk(d) {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else if (entry.isFile() && entry.name.endsWith('.js')) files.push(p);
    }
  })(abs);

  let allOk = true;
  for (const f of files) {
    const res = preflightCheck(f);
    if (!res.ok) {
      allOk = false;
      console.error(res.message);
    }
  }
  return allOk;
}

module.exports = { preflightCheck, safeRequire, preflightCheckDir };
