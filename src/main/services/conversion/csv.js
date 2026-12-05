'use strict';

function detectDelimiter(text) {
  const sample = String(text || '').split(/\r?\n/).slice(0, 12).join('\n');
  const candidates = [',', ';', '\t', '|'];
  let best = ',';
  let bestScore = -1;
  for (const delimiter of candidates) {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < sample.length; i += 1) {
      const char = sample[i];
      if (char === '"') {
        if (inQuotes && sample[i + 1] === '"') i += 1;
        else inQuotes = !inQuotes;
      } else if (!inQuotes && char === delimiter) count += 1;
    }
    if (count > bestScore) {
      bestScore = count;
      best = delimiter;
    }
  }
  return best;
}

function parseCsv(input, delimiter) {
  const text = String(input || '').replace(/^\uFEFF/, '');
  const sep = delimiter || detectDelimiter(text);
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === sep) {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length) {
    row.push(field);
    if (row.length > 1 || row[0] !== '') rows.push(row);
  }
  return { rows, delimiter: sep };
}

function stringifyCsv(rows) {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const value = cell === null || cell === undefined ? '' : String(cell);
          return /[",\r\n]|^\s|\s$/.test(value) || value.includes(';') ? `"${value.replace(/"/g, '""')}"` : value;
        })
        .join(',')
    )
    .join('\r\n');
}

function rowsToObjects(rows) {
  if (!rows.length) return { headers: [], objects: [] };
  const rawHeaders = rows[0].map((header, index) => {
    const base = String(header || '').trim() || `column_${index + 1}`;
    return base;
  });
  const counts = new Map();
  const headers = rawHeaders.map((header) => {
    const count = (counts.get(header) || 0) + 1;
    counts.set(header, count);
    return count === 1 ? header : `${header}_${count}`;
  });
  const objects = rows.slice(1).map((row) => {
    const object = {};
    headers.forEach((header, index) => {
      object[header] = row[index] ?? '';
    });
    return object;
  });
  return { headers, objects };
}

function rowsToMarkdownTable(rows) {
  if (!rows.length) return '';
  const escapeCell = (value) => String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const width = Math.max(...rows.map((row) => row.length));
  const normalized = rows.map((row) => Array.from({ length: width }, (_, index) => escapeCell(row[index])));
  const [header, ...body] = normalized;
  return [`| ${header.join(' | ')} |`, `| ${header.map(() => '---').join(' | ')} |`, ...body.map((row) => `| ${row.join(' | ')} |`)].join('\n');
}

function rowsToHtmlTable(rows) {
  if (!rows.length) return '';
  const [header, ...body] = rows;
  const cell = (tag, value) => `<${tag}>${String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')}</${tag}>`;
  return [
    '<table>',
    `<thead><tr>${header.map((value) => cell('th', value)).join('')}</tr></thead>`,
    `<tbody>${body.map((row) => `<tr>${row.map((value) => cell('td', value)).join('')}</tr>`).join('')}</tbody>`,
    '</table>'
  ].join('\n');
}

function jsonToRows(value) {
  if (Array.isArray(value)) {
    if (value.every((item) => item && typeof item === 'object' && !Array.isArray(item))) {
      const headers = [...new Set(value.flatMap((item) => Object.keys(item)))];
      return [headers, ...value.map((item) => headers.map((header) => serializeCell(item[header])))];
    }
    return [['value'], ...value.map((item) => [serializeCell(item)])];
  }
  if (value && typeof value === 'object') {
    return [['key', 'value'], ...Object.entries(value).map(([key, item]) => [key, serializeCell(item)])];
  }
  return [['value'], [serializeCell(value)]];
}

function serializeCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

module.exports = {
  detectDelimiter,
  parseCsv,
  stringifyCsv,
  rowsToObjects,
  rowsToMarkdownTable,
  rowsToHtmlTable,
  jsonToRows
};
