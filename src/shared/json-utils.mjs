function locateJsonError(source) {
  let index = 0;
  const length = source.length;
  const fail = (message) => {
    const error = new Error(message);
    error.position = index;
    throw error;
  };
  const skip = () => {
    while (index < length && /\s/.test(source[index])) index += 1;
  };
  const parseString = () => {
    if (source[index] !== '"') fail('Expected a string');
    index += 1;
    while (index < length) {
      const char = source[index];
      if (char === '"') {
        index += 1;
        return;
      }
      if (char === '\\') {
        index += 1;
        if (index >= length) fail('Unterminated escape sequence');
        const escape = source[index];
        if (escape === 'u') {
          for (let offset = 1; offset <= 4; offset += 1) {
            if (!/[0-9a-fA-F]/.test(source[index + offset] || '')) fail('Invalid unicode escape');
          }
          index += 5;
          continue;
        }
        if (!'"\\/bfnrt'.includes(escape)) fail('Invalid escape sequence');
        index += 1;
        continue;
      }
      if (char.charCodeAt(0) < 0x20) fail('Control character in string');
      index += 1;
    }
    fail('Unterminated string');
  };
  const parseNumber = () => {
    const match = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(source.slice(index));
    if (!match) fail('Expected a number');
    index += match[0].length;
  };
  const parseValue = () => {
    skip();
    const char = source[index];
    if (char === '{') {
      index += 1;
      skip();
      if (source[index] === '}') {
        index += 1;
        return;
      }
      while (true) {
        skip();
        parseString();
        skip();
        if (source[index] !== ':') fail('Expected ":" after a property name');
        index += 1;
        parseValue();
        skip();
        if (source[index] === '}') {
          index += 1;
          return;
        }
        if (source[index] !== ',') fail('Expected "," or "}"');
        index += 1;
      }
    }
    if (char === '[') {
      index += 1;
      skip();
      if (source[index] === ']') {
        index += 1;
        return;
      }
      while (true) {
        parseValue();
        skip();
        if (source[index] === ']') {
          index += 1;
          return;
        }
        if (source[index] !== ',') fail('Expected "," or "]"');
        index += 1;
      }
    }
    if (char === '"') {
      parseString();
      return;
    }
    if (char === '-' || (char >= '0' && char <= '9')) {
      parseNumber();
      return;
    }
    for (const literal of ['true', 'false', 'null']) {
      if (source.startsWith(literal, index)) {
        index += literal.length;
        return;
      }
    }
    fail(char === undefined ? 'Unexpected end of JSON input' : `Unexpected token "${char}"`);
  };

  try {
    parseValue();
    skip();
    if (index < length) fail('Unexpected content after the JSON value');
    return null;
  } catch (error) {
    return Number.isInteger(error.position) ? error.position : null;
  }
}

export function parseJsonDetailed(text) {
  const source = String(text ?? '');
  try {
    return { valid: true, value: JSON.parse(source), error: null };
  } catch (error) {
    const message = error.message || 'Invalid JSON';
    const match = /position\s+(\d+)/i.exec(message);
    const position = match ? Number(match[1]) : locateJsonError(source);
    let line = null;
    let column = null;
    if (position !== null) {
      const before = source.slice(0, position);
      line = before.split('\n').length;
      column = position - before.lastIndexOf('\n');
    }
    return { valid: false, value: undefined, error: { message, position, line, column } };
  }
}

export function formatJson(text, indent = 2) {
  const parsed = parseJsonDetailed(text);
  if (!parsed.valid) throw new Error(parsed.error.message);
  return JSON.stringify(parsed.value, null, Math.max(0, Math.min(8, Number(indent) || 2)));
}

export function minifyJson(text) {
  const parsed = parseJsonDetailed(text);
  if (!parsed.valid) throw new Error(parsed.error.message);
  return JSON.stringify(parsed.value);
}

function escapeHtml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

export function highlightJson(text) {
  const source = String(text ?? '');
  const token = /("(?:\\.|[^"\\])*"\s*:)|("(?:\\.|[^"\\])*")|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  let html = '';
  let last = 0;
  let match;
  while ((match = token.exec(source))) {
    html += escapeHtml(source.slice(last, match.index));
    if (match[1]) html += `<span class="json-key">${escapeHtml(match[1])}</span>`;
    else if (match[2]) html += `<span class="json-string">${escapeHtml(match[2])}</span>`;
    else if (match[3]) html += `<span class="json-literal">${escapeHtml(match[3])}</span>`;
    else html += `<span class="json-number">${escapeHtml(match[4])}</span>`;
    last = match.index + match[0].length;
  }
  html += escapeHtml(source.slice(last));
  return html;
}

function valueLabel(value) {
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return JSON.stringify(value.length > 120 ? `${value.slice(0, 117)}...` : value);
  if (value === null || typeof value !== 'object') return String(value);
  if (Array.isArray(value)) return `Array(${value.length})`;
  return `Object(${Object.keys(value).length})`;
}

export function diffJson(left, right, path = '$', out = []) {
  if (Object.is(left, right)) return out;
  const leftType = Array.isArray(left) ? 'array' : left === null ? 'null' : typeof left;
  const rightType = Array.isArray(right) ? 'array' : right === null ? 'null' : typeof right;
  if (leftType !== rightType || leftType !== 'object' && leftType !== 'array') {
    out.push({ path, type: 'changed', left: valueLabel(left), right: valueLabel(right) });
    return out;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
      if (index >= left.length) out.push({ path: `${path}[${index}]`, type: 'added', left: 'missing', right: valueLabel(right[index]) });
      else if (index >= right.length) out.push({ path: `${path}[${index}]`, type: 'removed', left: valueLabel(left[index]), right: 'missing' });
      else diffJson(left[index], right[index], `${path}[${index}]`, out);
    }
    return out;
  }
  const keys = new Set([...Object.keys(left || {}), ...Object.keys(right || {})]);
  for (const key of [...keys].sort()) {
    const childPath = /^[A-Za-z_$][\w$]*$/.test(key) ? `${path}.${key}` : `${path}[${JSON.stringify(key)}]`;
    if (!(key in (left || {}))) out.push({ path: childPath, type: 'added', left: 'missing', right: valueLabel(right[key]) });
    else if (!(key in (right || {}))) out.push({ path: childPath, type: 'removed', left: valueLabel(left[key]), right: 'missing' });
    else diffJson(left[key], right[key], childPath, out);
  }
  return out;
}

export function compareJson(leftText, rightText) {
  const left = parseJsonDetailed(leftText);
  const right = parseJsonDetailed(rightText);
  if (!left.valid) throw new Error(`Left JSON is invalid: ${left.error.message}`);
  if (!right.valid) throw new Error(`Right JSON is invalid: ${right.error.message}`);
  const changes = diffJson(left.value, right.value);
  return { equal: changes.length === 0, changes };
}
