'use strict';

/**
 * A user-facing error with a stable code. The renderer only ever receives the
 * message/details we build here, never a raw stack trace.
 */
class NexusError extends Error {
  constructor(code, message, details) {
    super(message);
    this.name = 'NexusError';
    this.code = code;
    this.details = details || null;
  }
}

function toUserError(error) {
  if (error instanceof NexusError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  const message = error && error.message ? String(error.message) : 'An unexpected error occurred.';
  return { code: 'UNEXPECTED', message, details: null };
}

module.exports = { NexusError, toUserError };
