import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';

describe('FlagPulse Dashboard UI', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
    vi.restoreAllMocks();
  });

  it('renders Sign In / Register auth page when unauthenticated', async () => {
    render(<App />);

    expect(await screen.findByText('Sign in to FlagPulse')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Register' }));
    expect(screen.getByText('Create your workspace')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('ShopSphere Commerce')).toBeInTheDocument();
  });

  it('loads workspace, renders Org Intelligence, and enforces Production kill-switch modal', async () => {
    localStorage.setItem('ff_access_token', 'fake-jwt-token');
    localStorage.setItem('ff_refresh_token', 'fake-refresh-token');

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);

      if (url.endsWith('/api/v1/auth/me')) {
        return new Response(
          JSON.stringify({
            user: {
              id: 1,
              email: 'asha@shopsphere.local',
              fullName: 'Asha Patel',
              isActive: true,
              lastLoginAt: null,
              createdAt: new Date().toISOString()
            },
            organizations: [
              { id: 1, name: 'ShopSphere Commerce', slug: 'shopsphere', planTier: 'PRO', role: 'ADMIN' }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.endsWith('/api/v1/organizations/1/projects')) {
        return new Response(
          JSON.stringify({
            projects: [
              {
                id: 10,
                organizationId: 1,
                name: 'ShopSphere Web',
                projectKey: 'shopsphere-web',
                description: null,
                archivedAt: null,
                createdAt: new Date().toISOString(),
                environments: [
                  {
                    id: 101,
                    organizationId: 1,
                    projectId: 10,
                    name: 'Production',
                    envKey: 'production',
                    isProduction: true,
                    sortOrder: 3,
                    configVersion: 4
                  }
                ]
              }
            ]
          }),
          { status: 200 }
        );
      }

      if (url.includes('/api/v1/organizations/1/insights')) {
        return new Response(
          JSON.stringify({
            windowDays: 30,
            workforce: {
              totalMembers: 4,
              roles: { ADMIN: 1, DEVELOPER: 2, VIEWER: 1 },
              activeMembersLast7Days: 3,
              topContributors: []
            },
            portfolio: {
              totalProjects: 1,
              totalEnvironments: 3,
              flags: { totalActive: 2, enabled: 1, disabled: 1, archived: 0, stale: 0 },
              flagTypes: { BOOLEAN: 2, STRING: 0, NUMBER: 0, JSON: 0 }
            },
            releaseVelocity: { rolloutChanges: 5, killSwitchesTriggered: 1, promotionsCount: 1 },
            reachAndTraffic: {
              knownApplicationUsers: 120,
              totalEvaluations: 540,
              totalExposures: 320,
              totalConversions: 45,
              avgEvaluationLatencyMs: 1.8
            },
            projects: []
          }),
          { status: 200 }
        );
      }

      if (url.includes('/api/v1/organizations/1/environments/101/flags')) {
        return new Response(
          JSON.stringify({
            flags: [
              {
                id: 200,
                organizationId: 1,
                projectId: 10,
                environmentId: 101,
                flagKey: 'new_checkout',
                name: 'Redesigned Checkout',
                description: null,
                flagType: 'BOOLEAN',
                defaultValue: false,
                enabledValue: true,
                isEnabled: true,
                rolloutPercentage: 25,
                rolloutSalt: 'v1',
                targetingRules: null,
                prerequisiteFlagId: null,
                isPermanent: false,
                staleAfterDays: 30,
                isStale: false,
                configVersion: 4,
                archivedAt: null,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString()
              }
            ]
          }),
          { status: 200 }
        );
      }

      return new Response('{}', { status: 200 });
    });

    globalThis.fetch = mockFetch as unknown as typeof fetch;

    render(<App />);

    // Org Intelligence loads with KPIs
    expect(await screen.findByText('Organization Intelligence')).toBeInTheDocument();
    expect(screen.getByText('TEAM WORKFORCE')).toBeInTheDocument();
    expect(screen.getByText('540')).toBeInTheDocument();

    // Navigate to Feature Flags
    fireEvent.click(screen.getByRole('link', { name: 'Feature Flags' }));
    expect(await screen.findByText('Redesigned Checkout')).toBeInTheDocument();

    // Clicking toggle on an enabled Production flag opens Kill-Switch Confirmation Modal
    fireEvent.click(screen.getByRole('button', { name: 'Toggle new_checkout' }));
    await waitFor(() => {
      expect(screen.getByText('Confirm Production Kill Switch')).toBeInTheDocument();
    });
  });
});
