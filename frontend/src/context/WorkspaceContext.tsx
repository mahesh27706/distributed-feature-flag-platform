import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { apiRequest, clearStoredTokens, getStoredTokens, storeTokens } from '../lib/api';
import {
  EnvironmentItem,
  OrganizationSummary,
  PlatformUser,
  ProjectItem
} from '../types/api';

interface WorkspaceContextValue {
  user: PlatformUser | null;
  organizations: OrganizationSummary[];
  activeOrg: OrganizationSummary | null;
  projects: ProjectItem[];
  activeProject: ProjectItem | null;
  activeEnv: EnvironmentItem | null;
  authLoading: boolean;
  setActiveOrgId: (id: number) => void;
  setActiveProjectId: (id: number) => void;
  setActiveEnvId: (id: number) => void;
  login: (email: string, password: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  refreshWorkspace: () => Promise<void>;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<PlatformUser | null>(null);
  const [organizations, setOrganizations] = useState<OrganizationSummary[]>([]);
  const [activeOrgId, setActiveOrgIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem('ff_active_org');
    return saved ? Number(saved) : null;
  });
  const [projects, setProjects] = useState<ProjectItem[]>([]);
  const [activeProjectId, setActiveProjectIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem('ff_active_project');
    return saved ? Number(saved) : null;
  });
  const [activeEnvId, setActiveEnvIdState] = useState<number | null>(() => {
    const saved = localStorage.getItem('ff_active_env');
    return saved ? Number(saved) : null;
  });
  const [authLoading, setAuthLoading] = useState(true);

  const loadProjects = useCallback(async (orgId: number) => {
    const res = await apiRequest<{ projects: ProjectItem[] }>(`/organizations/${orgId}/projects`);
    setProjects(res.projects);
    return res.projects;
  }, []);

  const refreshWorkspace = useCallback(async () => {
    const { accessToken } = getStoredTokens();
    if (!accessToken) {
      setUser(null);
      setOrganizations([]);
      setProjects([]);
      setAuthLoading(false);
      return;
    }

    try {
      const me = await apiRequest<{ user: PlatformUser; organizations: OrganizationSummary[] }>(
        '/auth/me'
      );
      setUser(me.user);
      setOrganizations(me.organizations);

      const resolvedOrg =
        me.organizations.find((o) => o.id === activeOrgId) ?? me.organizations[0] ?? null;
      if (resolvedOrg) {
        setActiveOrgIdState(resolvedOrg.id);
        localStorage.setItem('ff_active_org', String(resolvedOrg.id));
        const orgProjects = await loadProjects(resolvedOrg.id);
        const resolvedProj =
          orgProjects.find((p) => p.id === activeProjectId) ?? orgProjects[0] ?? null;
        if (resolvedProj) {
          setActiveProjectIdState(resolvedProj.id);
          localStorage.setItem('ff_active_project', String(resolvedProj.id));
          const resolvedEnv =
            resolvedProj.environments.find((e) => e.id === activeEnvId) ??
            resolvedProj.environments[0] ??
            null;
          if (resolvedEnv) {
            setActiveEnvIdState(resolvedEnv.id);
            localStorage.setItem('ff_active_env', String(resolvedEnv.id));
          }
        } else {
          setActiveProjectIdState(null);
          setActiveEnvIdState(null);
        }
      }
    } catch {
      clearStoredTokens();
      setUser(null);
      setOrganizations([]);
      setProjects([]);
    } finally {
      setAuthLoading(false);
    }
  }, [activeOrgId, activeProjectId, activeEnvId, loadProjects]);

  useEffect(() => {
    void refreshWorkspace();
  }, [refreshWorkspace]);

  const setActiveOrgId = useCallback(
    (id: number) => {
      setActiveOrgIdState(id);
      localStorage.setItem('ff_active_org', String(id));
      localStorage.removeItem('ff_active_project');
      localStorage.removeItem('ff_active_env');
      setActiveProjectIdState(null);
      setActiveEnvIdState(null);
      void loadProjects(id).then((loaded) => {
        const firstProj = loaded[0] ?? null;
        if (firstProj) {
          setActiveProjectIdState(firstProj.id);
          localStorage.setItem('ff_active_project', String(firstProj.id));
          const firstEnv = firstProj.environments[0] ?? null;
          if (firstEnv) {
            setActiveEnvIdState(firstEnv.id);
            localStorage.setItem('ff_active_env', String(firstEnv.id));
          }
        }
      });
      queryClient.invalidateQueries();
    },
    [loadProjects, queryClient]
  );

  const setActiveProjectId = useCallback(
    (id: number) => {
      setActiveProjectIdState(id);
      localStorage.setItem('ff_active_project', String(id));
      const proj = projects.find((p) => p.id === id);
      const firstEnv = proj?.environments[0] ?? null;
      if (firstEnv) {
        setActiveEnvIdState(firstEnv.id);
        localStorage.setItem('ff_active_env', String(firstEnv.id));
      } else {
        setActiveEnvIdState(null);
      }
      queryClient.invalidateQueries();
    },
    [projects, queryClient]
  );

  const setActiveEnvId = useCallback(
    (id: number) => {
      setActiveEnvIdState(id);
      localStorage.setItem('ff_active_env', String(id));
      queryClient.invalidateQueries();
    },
    [queryClient]
  );

  const login = async (email: string, password: string) => {
    const res = await apiRequest<{
      user: PlatformUser;
      organizations: OrganizationSummary[];
      tokens: { accessToken: string; refreshToken: string };
    }>('/auth/login', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify({ email, password })
    });
    storeTokens(res.tokens.accessToken, res.tokens.refreshToken);
    await refreshWorkspace();
  };

  const register = async (input: {
    email: string;
    password: string;
    fullName: string;
    organizationName: string;
  }) => {
    const res = await apiRequest<{
      user: PlatformUser;
      organizations: OrganizationSummary[];
      tokens: { accessToken: string; refreshToken: string };
    }>('/auth/register', {
      method: 'POST',
      skipAuth: true,
      body: JSON.stringify(input)
    });
    storeTokens(res.tokens.accessToken, res.tokens.refreshToken);
    await refreshWorkspace();
  };

  const logout = async () => {
    const { refreshToken } = getStoredTokens();
    if (refreshToken) {
      await apiRequest('/auth/logout', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ refreshToken })
      }).catch(() => {});
    }
    clearStoredTokens();
    setUser(null);
    setOrganizations([]);
    setProjects([]);
    queryClient.clear();
  };

  const activeOrg = organizations.find((o) => o.id === activeOrgId) ?? organizations[0] ?? null;
  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
  const activeEnv =
    activeProject?.environments.find((e) => e.id === activeEnvId) ??
    activeProject?.environments[0] ??
    null;

  return (
    <WorkspaceContext.Provider
      value={{
        user,
        organizations,
        activeOrg,
        projects,
        activeProject,
        activeEnv,
        authLoading,
        setActiveOrgId,
        setActiveProjectId,
        setActiveEnvId,
        login,
        register,
        logout,
        refreshWorkspace
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider');
  }
  return ctx;
}
