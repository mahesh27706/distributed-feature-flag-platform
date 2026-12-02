import { NextFunction, Request, Response } from 'express';
import client from 'prom-client';

export class PlatformMetrics {
  public readonly registry: client.Registry;
  public readonly httpRequestsTotal: client.Counter<'method' | 'route' | 'status_code'>;
  public readonly httpRequestDurationMs: client.Histogram<'method' | 'route' | 'status_code'>;
  public readonly flagEvaluationsTotal: client.Counter<'reason'>;
  public readonly flagEvaluationDurationMs: client.Histogram;
  public readonly configCacheEventsTotal: client.Counter<'result'>;
  public readonly telemetryEventsIngestedTotal: client.Counter<'event_type' | 'transport'>;

  constructor(collectDefaults = true) {
    this.registry = new client.Registry();
    this.registry.setDefaultLabels({ service: 'feature-flag-backend' });

    if (collectDefaults) {
      client.collectDefaultMetrics({ register: this.registry });
    }

    this.httpRequestsTotal = new client.Counter({
      name: 'ff_http_requests_total',
      help: 'Total HTTP requests processed by the API',
      labelNames: ['method', 'route', 'status_code'],
      registers: [this.registry]
    });

    this.httpRequestDurationMs = new client.Histogram({
      name: 'ff_http_request_duration_ms',
      help: 'HTTP request latency in milliseconds',
      labelNames: ['method', 'route', 'status_code'],
      buckets: [1, 5, 10, 25, 50, 100, 250, 500, 1000],
      registers: [this.registry]
    });

    this.flagEvaluationsTotal = new client.Counter({
      name: 'ff_flag_evaluations_total',
      help: 'Total feature flag evaluations by reason code',
      labelNames: ['reason'],
      registers: [this.registry]
    });

    this.flagEvaluationDurationMs = new client.Histogram({
      name: 'ff_flag_evaluation_duration_ms',
      help: 'Feature flag evaluation duration in milliseconds',
      buckets: [0.2, 0.5, 1, 2, 5, 10, 25, 50],
      registers: [this.registry]
    });

    this.configCacheEventsTotal = new client.Counter({
      name: 'ff_config_cache_events_total',
      help: 'Configuration cache lookup outcomes',
      labelNames: ['result'],
      registers: [this.registry]
    });

    this.telemetryEventsIngestedTotal = new client.Counter({
      name: 'ff_telemetry_events_ingested_total',
      help: 'Total telemetry events ingested by event type and transport',
      labelNames: ['event_type', 'transport'],
      registers: [this.registry]
    });
  }
}

export const defaultMetrics = new PlatformMetrics(process.env.NODE_ENV !== 'test');

export function createMetricsMiddleware(metrics: PlatformMetrics) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const start = performance.now();
    res.on('finish', () => {
      const durationMs = performance.now() - start;
      const routePath =
        req.route && typeof req.route.path === 'string'
          ? `${req.baseUrl}${req.route.path}`
          : req.path;

      const labels = {
        method: req.method,
        route: routePath,
        status_code: String(res.statusCode)
      };

      metrics.httpRequestsTotal.inc(labels);
      metrics.httpRequestDurationMs.observe(labels, durationMs);
    });
    next();
  };
}
