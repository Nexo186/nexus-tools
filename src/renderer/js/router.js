export function parseRoute(hash = window.location.hash) {
  const raw = String(hash || '').replace(/^#\/?/, '').trim();
  if (!raw) return { name: 'home', id: null };
  const [name, id] = raw.split('/');
  let decodedId = id || null;
  if (decodedId) {
    try {
      decodedId = decodeURIComponent(decodedId);
    } catch {
      // Keep the raw id for malformed hashes.
    }
  }
  return { name: name || 'home', id: decodedId };
}

export function navigate(path) {
  const next = `#/${String(path).replace(/^#?\/?/, '')}`;
  if (window.location.hash === next) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    window.location.hash = next;
  }
}

export function startRouter(callback) {
  const handle = () => callback(parseRoute());
  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}
