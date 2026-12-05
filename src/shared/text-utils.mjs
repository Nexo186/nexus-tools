function encodeBase64(text) {
  const bytes = new TextEncoder().encode(String(text));
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeBase64(value) {
  const cleaned = String(value).replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(cleaned) || cleaned.length % 4 === 1) {
    throw new Error('That is not valid Base64.');
  }
  let bytes;
  if (typeof Buffer !== 'undefined') bytes = Uint8Array.from(Buffer.from(cleaned, 'base64'));
  else {
    const binary = atob(cleaned);
    bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

export function base64Encode(text) {
  return encodeBase64(text);
}

export function base64Decode(value) {
  try {
    return decodeBase64(value);
  } catch {
    throw new Error('That is not valid Base64 (or it does not decode to UTF-8 text).');
  }
}

export function cleanupText(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function removeExtraWhitespace(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

export function removeDuplicateLines(text, { caseSensitive = true, trim = false } = {}) {
  const seen = new Set();
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => {
      const key = trim ? line.trim() : line;
      const normalized = caseSensitive ? key : key.toLowerCase();
      if (seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    })
    .join('\n');
}

export function sortLines(text, { direction = 'asc', caseSensitive = true, numeric = false } = {}) {
  const lines = String(text ?? '').split(/\r?\n/);
  const collator = new Intl.Collator(undefined, {
    numeric,
    sensitivity: caseSensitive ? 'variant' : 'base'
  });
  lines.sort((a, b) => collator.compare(a, b) * (direction === 'desc' ? -1 : 1));
  return lines.join('\n');
}

export function changeCase(text, mode) {
  const source = String(text ?? '');
  if (mode === 'upper') return source.toUpperCase();
  if (mode === 'lower') return source.toLowerCase();
  if (mode === 'title') return source.replace(/\S+/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());
  if (mode === 'sentence') {
    return source
      .toLowerCase()
      .replace(/(^\s*[a-z]|[.!?]\s+[a-z])/g, (match) => match.toUpperCase());
  }
  return source;
}

export function countStats(text) {
  const source = String(text ?? '');
  const words = source.trim() ? source.trim().split(/\s+/).length : 0;
  const lines = source.length ? source.split(/\r?\n/).length : 0;
  const paragraphs = source.trim() ? source.trim().split(/\n\s*\n/).length : 0;
  return {
    characters: source.length,
    charactersNoSpaces: source.replace(/\s/g, '').length,
    words,
    lines,
    paragraphs,
    bytes: new TextEncoder().encode(source).length
  };
}

export function findReplace(text, find, replace, { all = true, caseSensitive = true, regex = false } = {}) {
  const source = String(text ?? '');
  if (!find) return source;
  if (regex) {
    const flags = all ? (caseSensitive ? 'g' : 'gi') : caseSensitive ? '' : 'i';
    return source.replace(new RegExp(find, flags), replace);
  }
  if (caseSensitive) {
    if (all) return source.split(find).join(replace);
    const index = source.indexOf(find);
    return index === -1 ? source : source.slice(0, index) + replace + source.slice(index + find.length);
  }
  const escaped = find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return source.replace(new RegExp(escaped, all ? 'gi' : 'i'), replace);
}

export function linesToNumbered(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line, index) => `${String(index + 1).padStart(3, ' ')}  ${line}`)
    .join('\n');
}
