export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Distributed Feature Flag & Telemetry Platform API',
    version: '0.1.0',
    description:
      'REST API for feature flag management, deterministic evaluation, and separated evaluation/exposure/conversion telemetry.'
  },
  servers: [
    {
      url: '/api/v1',
      description: 'Version 1 API'
    }
  ],
  tags: [
    { name: 'Health', description: 'Liveness and readiness probes' }
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness check',
        description: 'Returns 200 when the Express HTTP server is running.',
        responses: {
          '200': {
            description: 'Service is alive',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    status: { type: 'string', example: 'ok' },
                    service: { type: 'string', example: 'feature-flag-backend' },
                    uptimeSeconds: { type: 'integer', example: 42 },
                    timestamp: { type: 'string', format: 'date-time' }
                  }
                }
              }
            }
          }
        }
      }
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness check',
        description: 'Verifies MySQL 8 connectivity and reports applied schema migrations.',
        responses: {
          '200': {
            description: 'Service and database are ready'
          },
          '503': {
            description: 'Database is unavailable'
          }
        }
      }
    }
  },
  components: {
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Request validation failed' },
              requestId: { type: 'string' },
              details: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    field: { type: 'string' },
                    message: { type: 'string' }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
} as const;
