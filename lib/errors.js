// @ts-check
// One error shape for every API answer: { code, message, request_id }. The message is for a person.
// A datastore failure on a write is 503 and says nothing was saved; never 400 (PLATFORM-STANDARD §8).
import { randomUUID } from 'node:crypto';

export class HttpError extends Error {
  /** @param {number} status @param {string} code @param {string} message */
  constructor(status, code, message) { super(message); this.status = status; this.code = code; }
}

/** @type {import('express').ErrorRequestHandler} */
export function errorHandler(err, req, res, _next) {
  const id = /** @type {any} */ (req).requestId || randomUUID();
  if (err instanceof HttpError) return res.status(err.status).json({ code: err.code, message: err.message, request_id: id });
  if (err && err.type === 'entity.parse.failed') return res.status(400).json({ code: 'BAD_JSON', message: 'The request body is not valid JSON.', request_id: id });
  if (err && err.type === 'entity.too.large') return res.status(413).json({ code: 'TOO_LARGE', message: 'The request is too large. Nothing was saved.', request_id: id });
  console.error(`[${id}] ${req.method} ${req.path}:`, err && err.stack || err);
  const db = err && typeof err.code === 'string' && /^[0-9A-Z]{5}$/.test(err.code);
  if (db || (err && /ECONNREFUSED|ETIMEDOUT|Connection terminated|timeout exceeded when trying to connect/.test(String(err.message)))) {
    return res.status(503).json({ code: 'STORE_UNAVAILABLE', message: req.method === 'GET'
      ? "SimplexCore couldn't read its database. Try again in a moment."
      : "SimplexCore couldn't reach its database. Nothing was saved.", request_id: id });
  }
  res.status(500).json({ code: 'SERVER_ERROR', message: 'Something went wrong on our side.', request_id: id });
}
