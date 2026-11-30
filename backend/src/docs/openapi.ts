export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Distributed Feature Flag & Telemetry Platform API',
    version: '0.3.0',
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
    { name: 'Health', description: 'Liveness and readiness probes' },
    { name: 'Auth', description: 'Registration, login, token rotation, and current profile' },
    { name: 'Organizations', description: 'Multi-tenant organization and RBAC member management' },
    { name: 'Projects', description: 'Projects, environments, and scoped SDK key management' },
    { name: 'Flags', description: 'Feature flags, kill switch, rollout history, and env promotion' },
    { name: 'Audit', description: 'Organization-wide configuration change history' }
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness check',
        responses: { '200': { description: 'Service is alive' } }
      }
    },
    '/ready': {
      get: {
        tags: ['Health'],
        summary: 'Readiness check',
        responses: {
          '200': { description: 'Service and database are ready' },
          '503': { description: 'Database is unavailable' }
        }
      }
    },
    '/auth/register': {
      post: {
        tags: ['Auth'],
        summary: 'Register a new platform user and initial organization (ADMIN)',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password', 'fullName', 'organizationName'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string', minLength: 8 },
                  fullName: { type: 'string' },
                  organizationName: { type: 'string' },
                  organizationSlug: { type: 'string' }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'Account and organization created' } }
      }
    },
    '/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Sign in and receive access + refresh tokens',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  password: { type: 'string' }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Authenticated' } }
      }
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate a refresh token and obtain a new access token',
        responses: { '200': { description: 'New token pair issued' } }
      }
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke a refresh token',
        responses: { '204': { description: 'Refresh token revoked' } }
      }
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile and organization memberships',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'Current user profile and organizations' } }
      }
    },
    '/organizations': {
      get: {
        tags: ['Organizations'],
        summary: 'List organizations the current user belongs to',
        security: [{ BearerAuth: [] }],
        responses: { '200': { description: 'List of organizations' } }
      },
      post: {
        tags: ['Organizations'],
        summary: 'Create a new organization',
        security: [{ BearerAuth: [] }],
        responses: { '201': { description: 'Organization created' } }
      }
    },
    '/organizations/{orgId}': {
      get: {
        tags: ['Organizations'],
        summary: 'Get organization details',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Organization summary' } }
      }
    },
    '/organizations/{orgId}/members': {
      get: {
        tags: ['Organizations'],
        summary: 'List organization members',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Member list' } }
      },
      post: {
        tags: ['Organizations'],
        summary: 'Add or provision a member (ADMIN only)',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '201': { description: 'Member added' } }
      }
    },
    '/organizations/{orgId}/projects': {
      get: {
        tags: ['Projects'],
        summary: 'List projects and environments in organization',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: { '200': { description: 'Project list' } }
      },
      post: {
        tags: ['Projects'],
        summary: 'Create project (auto-creates development, staging, production environments)',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'ShopSphere Web' },
                  projectKey: { type: 'string', example: 'shopsphere-web' },
                  description: { type: 'string' }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'Project created' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/environments': {
      post: {
        tags: ['Projects'],
        summary: 'Create an additional environment in a project',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '201': { description: 'Environment created' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/environments/{environmentId}/sdk-keys': {
      get: {
        tags: ['Projects'],
        summary: 'List scoped SDK keys (prefixes only)',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'SDK keys list' } }
      },
      post: {
        tags: ['Projects'],
        summary: 'Create a SERVER or CLIENT SDK key (plaintext shown once)',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '201': { description: 'SDK key created' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/environments/{environmentId}/sdk-keys/{keyId}/rotate': {
      post: {
        tags: ['Projects'],
        summary: 'Rotate an SDK key with optional grace period on the old key',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'keyId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '201': { description: 'New rotated SDK key created' } }
      }
    },
    '/organizations/{orgId}/environments/{environmentId}/flags': {
      get: {
        tags: ['Flags'],
        summary: 'List feature flags in an environment',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Feature flags list' } }
      },
      post: {
        tags: ['Flags'],
        summary: 'Create a typed feature flag in an environment',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['flagKey', 'name', 'defaultValue', 'enabledValue'],
                properties: {
                  flagKey: { type: 'string', example: 'new_checkout' },
                  name: { type: 'string', example: 'Redesigned Checkout' },
                  flagType: { type: 'string', enum: ['BOOLEAN', 'STRING', 'NUMBER', 'JSON'] },
                  defaultValue: { example: false },
                  enabledValue: { example: true },
                  isEnabled: { type: 'boolean', example: true },
                  rolloutPercentage: { type: 'number', example: 25 }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'Flag created' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}': {
      get: {
        tags: ['Flags'],
        summary: 'Get feature flag details',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Feature flag details' } }
      },
      patch: {
        tags: ['Flags'],
        summary: 'Update flag configuration and increment config version',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Flag updated' } }
      },
      delete: {
        tags: ['Flags'],
        summary: 'Archive (soft-delete) a feature flag',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Flag archived' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/toggle': {
      post: {
        tags: ['Flags'],
        summary: 'Kill switch toggle (requires changeReason when disabling in production)',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Flag toggled' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/rollouts': {
      get: {
        tags: ['Flags'],
        summary: 'Get rollout and configuration change history for a flag',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Rollout history' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/promote/preview': {
      post: {
        tags: ['Flags'],
        summary: 'Preview flag configuration diff between two environments',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Diff summary' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/promote/apply': {
      post: {
        tags: ['Flags'],
        summary: 'Promote flag configurations from source to target environment',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Promotion applied' } }
      }
    },
    '/organizations/{orgId}/audit-logs': {
      get: {
        tags: ['Audit'],
        summary: 'List paginated audit logs for the organization',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'query', schema: { type: 'integer' } },
          { name: 'environmentId', in: 'query', schema: { type: 'integer' } },
          { name: 'action', in: 'query', schema: { type: 'string' } }
        ],
        responses: { '200': { description: 'Audit logs and pagination' } }
      }
    }
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      }
    },
    schemas: {
      ErrorResponse: {
        type: 'object',
        properties: {
          error: {
            type: 'object',
            properties: {
              code: { type: 'string', example: 'VALIDATION_ERROR' },
              message: { type: 'string', example: 'Request validation failed' },
              requestId: { type: 'string' }
            }
          }
        }
      }
    }
  }
} as const;
