export async function unwrap(promise) {
  const response = await promise;
  if (!response || response.ok !== true) {
    const info = response && response.error ? response.error : { message: 'The operation failed.' };
    const error = new Error(info.message || 'The operation failed.');
    error.code = info.code || 'UNKNOWN';
    error.details = info.details || null;
    throw error;
  }
  return response.data;
}

export function errorText(error) {
  if (!error) return 'Something went wrong.';
  const base = error.message || String(error);
  if (error.details && typeof error.details === 'string') return `${base} ${error.details}`;
  if (error.details && error.details.message) return `${base} ${error.details.message}`;
  return base;
}

export function requireBridge() {
  if (!window.nexus) throw new Error('The NEXUS Tools bridge is unavailable. Start the app through Electron (npm start).');
  return window.nexus;
}
