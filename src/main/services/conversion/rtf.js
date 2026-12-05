'use strict';

const CP1252_EXTRA = {
  0x80: '\u20ac', 0x82: '\u201a', 0x83: '\u0192', 0x84: '\u201e', 0x85: '\u2026', 0x86: '\u2020',
  0x87: '\u2021', 0x88: '\u02c6', 0x89: '\u2030', 0x8a: '\u0160', 0x8b: '\u2039', 0x8c: '\u0152',
  0x8e: '\u017d', 0x91: '\u2018', 0x92: '\u2019', 0x93: '\u201c', 0x94: '\u201d', 0x95: '\u2022',
  0x96: '\u2013', 0x97: '\u2014', 0x98: '\u02dc', 0x99: '\u2122', 0x9a: '\u0161', 0x9b: '\u203a',
  0x9c: '\u0153', 0x9e: '\u017e', 0x9f: '\u0178'
};

const DESTINATIONS = new Set([
  'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'footer', 'headerl',
  'headerr', 'footerl', 'footerr', 'headerf', 'footerf', 'listtable', 'listoverridetable',
  'rsidtbl', 'generator', 'xmlnstbl', 'themedata', 'colorschememapping', 'datastore', 'latentstyles',
  'fldinst', 'filetbl', 'revtbl', 'pnseclvl', 'wgrffmtfilter'
]);

function cp1252Byte(code) {
  return CP1252_EXTRA[code] || String.fromCharCode(code);
}

/**
 * Small RTF-to-text reader. It handles ordinary word-processor RTF and skips
 * non-text destinations; it does not attempt to reproduce complex layout.
 */
function parseRtf(bufferOrText) {
  const text = Buffer.isBuffer(bufferOrText) ? bufferOrText.toString('latin1') : String(bufferOrText || '');
  let output = '';
  let groupDepth = 0;
  const stack = [{ skip: false, uc: 1 }];
  let pendingUnicodeSkip = 0;
  let i = 0;

  const current = () => stack[stack.length - 1];

  while (i < text.length) {
    const char = text[i];
    if (char === '{') {
      groupDepth += 1;
      stack.push({ skip: current().skip, uc: current().uc });
      i += 1;
      continue;
    }
    if (char === '}') {
      if (stack.length > 1) stack.pop();
      groupDepth = Math.max(0, groupDepth - 1);
      i += 1;
      continue;
    }
    if (char === '\\') {
      const next = text[i + 1];
      if (!next) break;
      if (next === "'") {
        const hex = text.slice(i + 2, i + 4);
        if (pendingUnicodeSkip > 0) pendingUnicodeSkip -= 1;
        else if (!current().skip) output += cp1252Byte(parseInt(hex, 16) || 0);
        i += 4;
        continue;
      }
      if (next === '\\' || next === '{' || next === '}') {
        if (!current().skip) output += next;
        i += 2;
        continue;
      }
      if (next === '*') {
        current().skip = true;
        i += 2;
        continue;
      }
      if (next === '~') {
        if (!current().skip) output += '\u00a0';
        i += 2;
        continue;
      }
      if (next === '-') {
        i += 2;
        continue;
      }
      if (/[a-zA-Z]/.test(next)) {
        let j = i + 1;
        while (j < text.length && /[a-zA-Z]/.test(text[j])) j += 1;
        const word = text.slice(i + 1, j);
        let sign = 1;
        if (text[j] === '-') {
          sign = -1;
          j += 1;
        }
        let digits = '';
        while (j < text.length && /[0-9]/.test(text[j])) {
          digits += text[j];
          j += 1;
        }
        if (text[j] === ' ') j += 1;
        const parameter = digits ? sign * Number(digits) : null;
        i = j;

        if (DESTINATIONS.has(word)) {
          current().skip = true;
          continue;
        }
        if (word === 'uc' && parameter !== null) {
          current().uc = parameter;
          continue;
        }
        if (word === 'u' && parameter !== null) {
          if (!current().skip) {
            output += String.fromCharCode(parameter < 0 ? parameter + 65536 : parameter);
          }
          pendingUnicodeSkip = current().uc;
          continue;
        }
        if (current().skip) continue;
        if (word === 'par' || word === 'line' || word === 'sect' || word === 'page') output += '\n';
        else if (word === 'tab') output += '\t';
        else if (word === 'emdash') output += '\u2014';
        else if (word === 'endash') output += '\u2013';
        else if (word === 'bullet') output += '\u2022';
        else if (word === 'lquote') output += '\u2018';
        else if (word === 'rquote') output += '\u2019';
        else if (word === 'ldblquote') output += '\u201c';
        else if (word === 'rdblquote') output += '\u201d';
        continue;
      }
      i += 2;
      continue;
    }
    if (char === '\r' || char === '\n') {
      i += 1;
      continue;
    }
    if (pendingUnicodeSkip > 0) {
      pendingUnicodeSkip -= 1;
      i += 1;
      continue;
    }
    if (!current().skip) output += char;
    i += 1;
  }

  return output
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

function escapeRtfText(value) {
  let out = '';
  for (const char of String(value ?? '')) {
    const code = char.codePointAt(0);
    if (char === '\\' || char === '{' || char === '}') out += `\\${char}`;
    else if (char === '\n') out += '\\par\n';
    else if (char === '\t') out += '\\tab ';
    else if (code > 127) {
      if (code > 65535) {
        for (const unit of char) out += `\\u${unit.charCodeAt(0)}?`;
      } else {
        out += `\\u${code}?`;
      }
    } else out += char;
  }
  return out;
}

function writeRtf(text) {
  return `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Calibri;}}\\fs22 ${escapeRtfText(text)}\\par}\n`;
}

module.exports = { parseRtf, writeRtf, escapeRtfText };
