import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';

declare global {
  namespace Express {
    interface Request {
      traceId?: string;
      spanId?: string;
    }
  }
}

const TRACEPARENT_REGEX = /^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/;

/**
 * Propagates W3C traceparent headers or generates a fresh OpenTelemetry-compatible trace/span ID.
 */
export function traceContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('traceparent');
  const match = incoming ? TRACEPARENT_REGEX.exec(incoming.trim().toLowerCase()) : null;

  const traceId = match ? match[1] : crypto.randomBytes(16).toString('hex');
  const spanId = crypto.randomBytes(8).toString('hex');

  req.traceId = traceId;
  req.spanId = spanId;

  res.setHeader('X-Trace-Id', traceId);
  res.setHeader('traceparent', `00-${traceId}-${spanId}-01`);
  next();
}
