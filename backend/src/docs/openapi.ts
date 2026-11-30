export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Distributed Feature Flag & Telemetry Platform API',
    version: '0.2.0',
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
    { name: 'Organizations', description: 'Multi-tenant organization and RBAC member management' }
  ],
  paths: {
    '/health': {
      get: {
        tags: ['Health'],
        summary: 'Liveness check',
        responses: {
          '200': { description: 'Service is alive' }
        }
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
                  email: { type: 'string', format: 'email', example: 'founder@acme.dev' },
                  password: { type: 'string', minLength: 8, example: 'StrongPass123!' },
                  fullName: { type: 'string', example: 'Asha Patel' },
                  organizationName: { type: 'string', example: 'Acme Corp' },
                  organizationSlug: { type: 'string', example: 'acme-corp' }
                }
              }
            }
          }
        },
        responses: {
          '201': { description: 'Account and organization created with access & refresh tokens' },
          '409': { description: 'Email or organization slug already exists' }
        }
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
        responses: {
          '200': { description: 'Authenticated' },
          '401': { description: 'Invalid credentials' }
        }
      }
    },
    '/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate a refresh token and obtain a new access token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: {
                  refreshToken: { type: 'string' }
                }
              }
            }
          }
        },
        responses: {
          '200': { description: 'New token pair issued' },
          '401': { description: 'Invalid, expired, or revoked refresh token' }
        }
      }
    },
    '/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke a refresh token',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['refreshToken'],
                properties: {
                  refreshToken: { type: 'string' }
                }
              }
            }
          }
        },
        responses: {
          '204': { description: 'Refresh token revoked' }
        }
      }
    },
    '/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile and organization memberships',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'Current user profile and organizations' },
          '401': { description: 'Unauthorized' }
        }
      }
    },
    '/organizations': {
      get: {
        tags: ['Organizations'],
        summary: 'List organizations the current user belongs to',
        security: [{ BearerAuth: [] }],
        responses: {
          '200': { description: 'List of organizations' }
        }
      },
      post: {
        tags: ['Organizations'],
        summary: 'Create a new organization (caller becomes ADMIN)',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'ShopSphere Labs' },
                  slug: { type: 'string', example: 'shopsphere-labs' }
                }
              }
            }
          }
        },
        responses: {
          '201': { description: 'Organization created' }
        }
      }
    },
    '/organizations/{orgId}': {
      get: {
        tags: ['Organizations'],
        summary: 'Get organization details (member required)',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: 'Organization summary' },
          '403': { description: 'Cross-tenant access denied' }
        }
      }
    },
    '/organizations/{orgId}/members': {
      get: {
        tags: ['Organizations'],
        summary: 'List organization members (member required)',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        responses: {
          '200': { description: 'Member list' },
          '403': { description: 'Forbidden' }
        }
      },
      post: {
        tags: ['Organizations'],
        summary: 'Add or provision a member in the organization (ADMIN only)',
        security: [{ BearerAuth: [] }],
        parameters: [{ name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'role'],
                properties: {
                  email: { type: 'string', format: 'email' },
                  role: { type: 'string', enum: ['ADMIN', 'DEVELOPER', 'VIEWER'] },
                  fullName: { type: 'string' },
                  temporaryPassword: { type: 'string', minLength: 8 }
                }
              }
            }
          }
        },
        responses: {
          '201': { description: 'Member added' },
          '403': { description: 'ADMIN role required or cross-tenant access denied' }
        }
      }
    },
    '/organizations/{orgId}/members/{userId}': {
      patch: {
        tags: ['Organizations'],
        summary: 'Update member role (ADMIN only)',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'userId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['role'],
                properties: {
                  role: { type: 'string', enum: ['ADMIN', 'DEVELOPER', 'VIEWER'] }
                }
              }
            }
          }
        },
        responses: {
          '200': { description: 'Role updated' },
          '409': { description: 'Cannot demote last ADMIN' }
        }
      },
      delete: {
        tags: ['Organizations'],
        summary: 'Remove member from organization (ADMIN only)',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'userId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: {
          '204': { description: 'Member removed' },
          '409': { description: 'Cannot remove last ADMIN' }
        }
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
