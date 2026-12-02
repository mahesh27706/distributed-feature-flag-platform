export const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Distributed Feature Flag & Telemetry Platform API',
    version: '0.4.0',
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
    { name: 'Groups', description: 'Reusable user cohorts for group targeting' },
    { name: 'Flags', description: 'Feature flags, kill switch, rollout history, and env promotion' },
    { name: 'Evaluation', description: 'SDK evaluation and dashboard debug playground' },
    { name: 'Telemetry', description: 'Separated evaluation, exposure, and conversion event ingestion' },
    { name: 'Analytics', description: 'Organization, project, and flag intelligence insights' },
    { name: 'Observability', description: 'Prometheus metrics and release health guardrails' },
    { name: 'Webhooks', description: 'Environment change webhook notifications' },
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
                  email: { type: 'string', format: 'email', example: 'founder@acme.dev' },
                  password: { type: 'string', example: 'StrongPass123!' }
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
        responses: { '200': { description: 'New token pair issued' } }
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'QA' },
                  envKey: { type: 'string', example: 'qa' },
                  isProduction: { type: 'boolean', example: false }
                }
              }
            }
          }
        },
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name'],
                properties: {
                  name: { type: 'string', example: 'Prod Backend Key' },
                  keyType: { type: 'string', enum: ['SERVER', 'CLIENT'], example: 'SERVER' }
                }
              }
            }
          }
        },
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  gracePeriodHours: { type: 'integer', example: 24 }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'New rotated SDK key created' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/groups': {
      get: {
        tags: ['Groups'],
        summary: 'List targeting user groups in a project',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Groups list' } }
      },
      post: {
        tags: ['Groups'],
        summary: 'Create a reusable user targeting group',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['groupKey', 'name'],
                properties: {
                  groupKey: { type: 'string', example: 'beta_testers' },
                  name: { type: 'string', example: 'Beta Testers' },
                  description: { type: 'string', example: 'Internal QA and early-access users' }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'Group created' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/groups/{groupId}/members': {
      get: {
        tags: ['Groups'],
        summary: 'List application users in a group',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'groupId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Group members' } }
      },
      post: {
        tags: ['Groups'],
        summary: 'Add an application user to a targeting group',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'groupId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['externalUserId'],
                properties: {
                  externalUserId: { type: 'string', example: 'customer_1001' },
                  attributes: {
                    type: 'object',
                    example: { plan: 'premium', country: 'India' }
                  }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'User added to group' } }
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  isEnabled: { type: 'boolean', example: true },
                  rolloutPercentage: { type: 'number', example: 50 },
                  changeReason: { type: 'string', example: 'Expanding rollout to 50%' }
                }
              }
            }
          }
        },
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['isEnabled'],
                properties: {
                  isEnabled: { type: 'boolean', example: false },
                  changeReason: { type: 'string', example: 'Disabling due to checkout error spike' }
                }
              }
            }
          }
        },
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['sourceEnvironmentId', 'targetEnvironmentId'],
                properties: {
                  sourceEnvironmentId: { type: 'integer', example: 2 },
                  targetEnvironmentId: { type: 'integer', example: 3 },
                  flagKeys: { type: 'array', items: { type: 'string' } }
                }
              }
            }
          }
        },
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
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['sourceEnvironmentId', 'targetEnvironmentId', 'changeReason'],
                properties: {
                  sourceEnvironmentId: { type: 'integer', example: 2 },
                  targetEnvironmentId: { type: 'integer', example: 3 },
                  changeReason: {
                    type: 'string',
                    example: 'Promoted verified staging flags to production'
                  },
                  flagKeys: { type: 'array', items: { type: 'string' } }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Promotion applied' } }
      }
    },
    '/sdk/config': {
      get: {
        tags: ['Evaluation'],
        summary: 'Fetch versioned environment flag snapshot (supports ETag & sinceVersion 304)',
        security: [{ SdkKeyAuth: [] }],
        parameters: [
          {
            name: 'sinceVersion',
            in: 'query',
            schema: { type: 'integer' },
            description: 'Return 304 Not Modified when configVersion <= sinceVersion'
          }
        ],
        responses: {
          '200': { description: 'Environment flag snapshot with configVersion and X-Cache header' },
          '304': { description: 'Configuration unchanged since ETag / sinceVersion' },
          '401': { description: 'Invalid or expired SDK key' }
        }
      }
    },
    '/sdk/stream': {
      get: {
        tags: ['Evaluation'],
        summary: 'Server-Sent Events (SSE) stream of environment config updates',
        security: [{ SdkKeyAuth: [] }],
        responses: {
          '200': { description: 'text/event-stream emitting connected and config_updated events' },
          '401': { description: 'Invalid or expired SDK key' }
        }
      }
    },
    '/evaluate': {
      post: {
        tags: ['Evaluation'],
        summary: 'Evaluate a single flag for an application context using an SDK key',
        security: [{ SdkKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['flagKey'],
                properties: {
                  flagKey: { type: 'string', example: 'new_checkout' },
                  fallbackValue: { example: false },
                  context: {
                    type: 'object',
                    properties: {
                      userId: { type: 'string', example: 'customer_1001' },
                      attributes: {
                        type: 'object',
                        example: { plan: 'premium', country: 'India' }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Deterministic flag evaluation result' } }
      }
    },
    '/evaluate/batch': {
      post: {
        tags: ['Evaluation'],
        summary: 'Evaluate up to 50 flags in one request using an SDK key',
        security: [{ SdkKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['flags'],
                properties: {
                  flags: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['flagKey'],
                      properties: {
                        flagKey: { type: 'string', example: 'new_checkout' },
                        fallbackValue: { example: false }
                      }
                    }
                  },
                  context: {
                    type: 'object',
                    properties: {
                      userId: { type: 'string', example: 'customer_1001' },
                      attributes: { type: 'object', example: { plan: 'premium' } }
                    }
                  }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Batch evaluation results' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/evaluate': {
      post: {
        tags: ['Evaluation'],
        summary: 'Debug Playground evaluation returning full rule & hash bucket trace',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  dryRun: { type: 'boolean', example: true },
                  fallbackValue: { example: false },
                  context: {
                    type: 'object',
                    properties: {
                      userId: { type: 'string', example: 'customer_1001' },
                      attributes: {
                        type: 'object',
                        example: { plan: 'premium', country: 'India' }
                      },
                      groupKeys: { type: 'array', items: { type: 'string' } }
                    }
                  }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Evaluation result with step-by-step trace' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/evaluations': {
      get: {
        tags: ['Evaluation'],
        summary: 'List recent recorded evaluation decisions for a flag',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } }
        ],
        responses: { '200': { description: 'Recent evaluation history' } }
      }
    },
    '/metrics': {
      get: {
        tags: ['Observability'],
        summary: 'Prometheus metrics exposition endpoint',
        responses: { '200': { description: 'Prometheus metrics text payload' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/health': {
      get: {
        tags: ['Observability'],
        summary: 'Evaluate release health SLIs and rollout recommendation for a flag',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Rollout health report' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/rollback': {
      post: {
        tags: ['Observability'],
        summary: 'Execute manual or safeguarded automated rollback for a flag',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['reason'],
                properties: {
                  reason: { type: 'string', example: 'Error rate exceeded 5% guardrail' },
                  autoEvaluate: { type: 'boolean', example: true }
                }
              }
            }
          }
        },
        responses: { '200': { description: 'Rollback outcome' } }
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
    },
    '/telemetry/events': {
      post: {
        tags: ['Telemetry'],
        summary: 'Ingest a batch of EVALUATION, EXPOSURE, and CONVERSION events',
        security: [{ SdkKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['events'],
                properties: {
                  events: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['eventType', 'userId'],
                      properties: {
                        eventId: { type: 'string' },
                        eventType: { type: 'string', enum: ['EVALUATION', 'EXPOSURE', 'CONVERSION'] },
                        flagKey: { type: 'string', example: 'new_checkout' },
                        userId: { type: 'string', example: 'customer_1001' },
                        eventName: { type: 'string', example: 'checkout_completed' },
                        value: { example: true }
                      }
                    }
                  }
                }
              }
            }
          }
        },
        responses: { '202': { description: 'Events accepted' } }
      }
    },
    '/telemetry/exposures': {
      post: {
        tags: ['Telemetry'],
        summary: 'Record a single feature exposure event',
        security: [{ SdkKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['flagKey', 'userId'],
                properties: {
                  flagKey: { type: 'string', example: 'new_checkout' },
                  userId: { type: 'string', example: 'customer_1001' },
                  value: { example: true },
                  sessionId: { type: 'string', example: 'sess_01' }
                }
              }
            }
          }
        },
        responses: { '202': { description: 'Exposure accepted' } }
      }
    },
    '/telemetry/conversions': {
      post: {
        tags: ['Telemetry'],
        summary: 'Record a downstream conversion event',
        security: [{ SdkKeyAuth: [] }],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['eventName', 'userId'],
                properties: {
                  eventName: { type: 'string', example: 'checkout_completed' },
                  flagKey: { type: 'string', example: 'new_checkout' },
                  userId: { type: 'string', example: 'customer_1001' },
                  properties: { type: 'object', example: { orderTotal: 1499, currency: 'INR' } }
                }
              }
            }
          }
        },
        responses: { '202': { description: 'Conversion accepted' } }
      }
    },
    '/organizations/{orgId}/insights': {
      get: {
        tags: ['Analytics'],
        summary: 'Organization-wide workforce, portfolio, release velocity, and traffic intelligence',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }
        ],
        responses: { '200': { description: 'Organization intelligence summary' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/insights': {
      get: {
        tags: ['Analytics'],
        summary: 'Project app health, SDK adoption, stale flags, and flag funnel matrix',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'days', in: 'query', schema: { type: 'integer', default: 30 } },
          { name: 'environmentId', in: 'query', schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Project insights summary' } }
      }
    },
    '/organizations/{orgId}/flags/{flagId}/analytics': {
      get: {
        tags: ['Analytics'],
        summary: 'Per-flag funnel counts, decision reason breakdown, and daily trend',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'flagId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'days', in: 'query', schema: { type: 'integer', default: 30 } }
        ],
        responses: { '200': { description: 'Flag analytics summary' } }
      }
    },
    '/organizations/{orgId}/projects/{projectId}/environments/{environmentId}/webhooks': {
      get: {
        tags: ['Webhooks'],
        summary: 'List webhooks configured for an environment',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        responses: { '200': { description: 'Webhooks list' } }
      },
      post: {
        tags: ['Webhooks'],
        summary: 'Create a signed outbound webhook for environment flag changes',
        security: [{ BearerAuth: [] }],
        parameters: [
          { name: 'orgId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'projectId', in: 'path', required: true, schema: { type: 'integer' } },
          { name: 'environmentId', in: 'path', required: true, schema: { type: 'integer' } }
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['name', 'targetUrl'],
                properties: {
                  name: { type: 'string', example: 'Prod Slack Alert' },
                  targetUrl: { type: 'string', example: 'https://hooks.example.com/services/abc' }
                }
              }
            }
          }
        },
        responses: { '201': { description: 'Webhook created with signingSecret shown once' } }
      }
    }
  },
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT'
      },
      SdkKeyAuth: {
        type: 'apiKey',
        in: 'header',
        name: 'X-SDK-Key'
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
