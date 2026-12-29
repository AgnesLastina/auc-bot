// src/utils/preflight.js
// Проверка синтаксиса JS-файлов перед require().
// Ловит то же, что ловит require (CommonJS-обёртка), + невидимые символы.
// Показывает файл, строку, колонку и фрагмент кода с подсветкой.

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const Module = require('module');

// ============ ЦВЕТА ============
function color(code, text) {
  const enabled = process.stdout.isTTY && !process.env.NO_COLOR;
  if (!enabled) return text;
  return `\x1b[${code}m${text}\x1b[0m`;
}

// ============ ПАРСИНГ СТЕКА ============
function parseStackLocation(err) {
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

// ============ ФРАГМЕНТ КОДА С ПОДСВЕТКОЙ ============
function formatSnippet(filePath, line, column) {
  try {
    const src = fs.readFileSync(filePath, 'utf8');
    const lines = src.split(/\r?\n/);
    const idx = Math.max(0, Math.min(line - 1, lines.length - 1));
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
        const caretLine =
          ' '.repeat(gutterWidth) + '   | ' + ' '.repeat(caretPos) + color('31', '^');
        out.push(caretLine);
      }
    }
    return out.join('\n');
  } catch (e) {
    return '(не удалось прочитать файл для фрагмента)';
  }
}

// ============ ПОДСКАЗКИ ============
function hintFor(err) {
  const msg = err.message || '';
  if (msg.includes("Unexpected token '}'")) return 'лишняя закрывающая скобка } или пропущена открывающая {';
  if (msg.includes("Unexpected token '{'")) return 'лишняя открывающая скобка { или пропущена закрывающая }';
  if (msg.includes('Unexpected end of input')) return 'не хватает закрывающей скобки } / ) / ] в конце файла';
  if (msg.includes("Unexpected token ')'")) return 'лишняя закрывающая скобка ) или пропущена открывающая (';
  if (msg.includes("Unexpected token '('")) return 'лишняя открывающая скобка ( или пропущена закрывающая )';
  if (msg.includes('Unexpected identifier')) return 'пропущена запятая, скобка или оператор';
  if (msg.includes('Unexpected string')) return 'пропущена запятая или оператор перед строкой';
  if (msg.includes('Unexpected number')) return 'пропущена запятая или оператор перед числом';
  if (msg.includes('missing ) after argument list')) return 'не хватает закрывающей ) в вызове функции';
  if (msg.includes('Invalid or unexpected token')) return 'недопустимый символ (часто — невидимый символ, BOM или кириллица в коде)';
  return '';
}

// ============ ПРОВЕРКА НЕВИДИМЫХ СИМВОЛОВ ============
const INVISIBLE = [
  { code: 0xFEFF, name: 'BOM' },
  { code: 0x200B, name: 'ZERO-WIDTH SPACE' },
  { code: 0x200C, name: 'ZERO-WIDTH NON-JOINER' },
  { code: 0x200D, name: 'ZERO-WIDTH JOINER' },
  { code: 0x00A0, name: 'NBSP' },
  { code: 0x2028, name: 'LINE SEPARATOR' },
  { code: 0x2029, name: 'PARAGRAPH SEPARATOR' },
  { code: 0x202F, name: 'NARROW NBSP' },
  { code: 0x2060, name: 'WORD JOINER' }
];

function findInvisibleChars(code) {
  const found = [];
  for (let i = 0; i < code.length; i++) {
    const ch = code.charCodeAt(i);
    for (const inv of INVISIBLE) {
      if (ch === inv.code) {
        // BOM в самом начале файла — нормально
        if (inv.code === 0xFEFF && i === 0) continue;
        found.push({ index: i, code: ch, name: inv.name });
        break;
      }
    }
  }
  return found;
}

function locate(code, index) {
  const before = code.slice(0, index);
  const line = before.split(/\r?\n/).length;
  const lastNl = before.lastIndexOf('\n');
  const column = index - lastNl;
  return { line, column };
}

function formatInvisibleReport(filePath, code, chars) {
  const rel = path.relative(process.cwd(), filePath);
  const lines = code.split(/\r?\n/);

  const out = [];
  out.push(`${color('33', '⚠️')} ${color('1', rel)}: найдены невидимые символы:`);

  for (const ch of chars) {
    const { line, column } = locate(code, ch.index);
    const lineText = lines[line - 1] ?? '';
    const caret = ' '.repeat(Math.max(0, column - 1)) + color('33', '^');
    out.push(`   ${color('33', `строка ${line}, колонка ${column}`)} — ${ch.name} (U+${ch.code.toString(16).toUpperCase().padStart(4, '0')})`);
    out.push(`   ${line} | ${lineText}`);
    out.push(`     | ${caret}`);
  }
  return out.join('\n');
}

// ============ СИНТАКСИЧЕСКАЯ ПРОВЕРКА (как require) ============
function checkSyntax(code, abs) {
  // Module.wrap оборачивает код в CommonJS-обёртку так же, как require(),
  // но мы только компилируем (vm.Script), не выполняем.
  const wrapped = Module.wrap(code);
  new vm.Script(wrapped, { filename: abs });
}

// ============ ОСНОВНАЯ ПРОВЕРКА ФАЙЛА ============
function preflightCheck(filePath) {
  const abs = path.resolve(filePath);

  if (!fs.existsSync(abs)) {
    return { ok: false, message: `${color('31', '❌')} файл не найден: ${path.relative(process.cwd(), abs)}` };
  }

  let code;
  try {
    code = fs.readFileSync(abs, 'utf8');
  } catch (e) {
    return { ok: false, message: `${color('31', '❌')} не удалось прочитать ${path.relative(process.cwd(), abs)}: ${e.message}` };
  }

  // Убираем BOM в начале файла (это нормально)
  if (code.charCodeAt(0) === 0xFEFF) code = code.slice(1);

  const rel = path.relative(process.cwd(), abs);

  // 1) Невидимые символы
  const invisible = findInvisibleChars(code);
  if (invisible.length > 0) {
    const report = formatInvisibleReport(abs, code, invisible);
    return {
      ok: false,
      message: `${report}\n   ${color('33', '⬆ удалите эти символы — они ломают require()')}`
    };
  }

  // 2) Синтаксис в CommonJS-обёртке
  try {
    checkSyntax(code, abs);
    return { ok: true };
  } catch (err) {
    const loc = parseStackLocation(err);
    // При Module.wrap номера строк сдвигаются на +1 (обёртка занимает строку),
    // поэтому корректируем: если строка > 1 — вычитаем 1.
    let line = loc?.line || 1;
    let column = loc?.column || 1;

    // Учитываем сдвиг из-за обёртки (Module.wrap добавляет префикс в ту же строку,
    // но V8 обычно указывает строку уже относительно wrapped-кода — без сдвига).
    // На всякий случай: если строка указывает на 1 больше, чем есть в файле — корректируем.
    const totalLines = code.split(/\r?\n/).length;
    if (line > totalLines) line = totalLines;

    const snippet = formatSnippet(abs, line, column);
    const hint = hintFor(err);

    const msg =
      `${color('31', '❌')} ${color('1', rel)}: ${err.message}\n` +
      `   ${color('31', `строка ${line}, колонка ${column}`)}\n` +
      `${snippet}\n` +
      (hint ? `   ${color('33', '⬆ ' + hint)}\n` : '');

    return { ok: false, message: msg };
  }
}

// ============ БЕЗОПАСНЫЙ REQUIRE ============
function safeRequire(modulePath) {
  let resolved;
  try {
    resolved = require.resolve(modulePath);
  } catch (e) {
    try {
      resolved = require.resolve(path.join(modulePath, 'index.js'));
    } catch (e2) {
      console.error(`${color('31', '❌')} Не найден модуль: ${modulePath}`);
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
    console.error(`${color('31', '❌')} ${path.relative(process.cwd(), resolved)}: ${e.message}`);
    if (e.stack) {
      const loc = parseStackLocation(e);
      if (loc) console.error(`   ${color('31', `строка ${loc.line}, колонка ${loc.column}`)}`);
      const first = e.stack.split('\n').find(l => l.includes('.js:'));
      if (first) console.error(`   ${first.trim()}`);
    }
    return null;
  }
}

// ============ ПРОВЕРКА ПАПКИ ============
function preflightCheckDir(dir) {
  const abs = path.resolve(dir);
  if (!fs.existsSync(abs)) {
    console.error(`${color('31', '❌')} Папка не найдена: ${path.relative(process.cwd(), abs)}`);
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

module.exports = {
  preflightCheck,
  safeRequire,
  preflightCheckDir,
  findInvisibleChars,
  formatInvisibleReport
};
