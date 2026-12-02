import React, { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Building2,
  Flag,
  FolderGit2,
  KeyRound,
  LogOut,
  Plus,
  ShieldCheck,
  Users
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { apiRequest } from '../lib/api';
import { Badge, ErrorBanner, Modal } from './ui';

export function Layout() {
  const {
    user,
    organizations,
    activeOrg,
    projects,
    activeProject,
    activeEnv,
    setActiveOrgId,
    setActiveProjectId,
    setActiveEnvId,
    logout,
    refreshWorkspace
  } = useWorkspace();

  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [projName, setProjName] = useState('');
  const [projDesc, setProjDesc] = useState('');
  const [projErr, setProjErr] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const canWrite = activeOrg?.role === 'ADMIN' || activeOrg?.role === 'DEVELOPER';

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeOrg) return;
    setProjErr(null);
    setCreating(true);
    try {
      const res = await apiRequest<{ project: { id: number } }>(
        `/organizations/${activeOrg.id}/projects`,
        {
          method: 'POST',
          body: JSON.stringify({ name: projName, description: projDesc || undefined })
        }
      );
      setProjName('');
      setProjDesc('');
      setCreateProjOpen(false);
      await refreshWorkspace();
      setActiveProjectId(res.project.id);
    } catch (err) {
      setProjErr(err instanceof Error ? err.message : 'Failed to create project');
    } finally {
      setCreating(false);
    }
  };

  const navItems = [
    { to: '/org/insights', label: 'Org Intelligence', icon: Building2 },
    { to: '/projects/insights', label: 'App & Project Health', icon: Activity },
    { to: '/flags', label: 'Feature Flags', icon: Flag },
    { to: '/groups', label: 'User Groups', icon: Users },
    { to: '/sdk-keys', label: 'SDK Keys & Webhooks', icon: KeyRound },
    { to: '/team-audit', label: 'Team & Audit Logs', icon: ShieldCheck }
  ];

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Sidebar */}
      <aside className="flex w-64 shrink-0 flex-col border-r border-slate-800 bg-slate-900 text-slate-200">
        <div className="flex items-center gap-2.5 border-b border-slate-800 px-5 py-4">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white font-bold">
            FP
          </div>
          <div>
            <div className="text-sm font-semibold text-white">FlagPulse</div>
            <div className="text-[11px] text-slate-400">Feature Control Plane</div>
          </div>
        </div>

        {/* Organization Switcher */}
        <div className="border-b border-slate-800 p-4 space-y-3">
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400">
              Organization
            </label>
            <div className="mt-1 flex items-center gap-2">
              <select
                value={activeOrg?.id ?? ''}
                onChange={(e) => setActiveOrgId(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
              >
                {organizations.map((org) => (
                  <option key={org.id} value={org.id}>
                    {org.name}
                  </option>
                ))}
              </select>
            </div>
            {activeOrg && (
              <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
                <span>Role: {activeOrg.role}</span>
                <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-indigo-300">
                  {activeOrg.planTier}
                </span>
              </div>
            )}
          </div>

          {/* Project Switcher */}
          <div>
            <div className="flex items-center justify-between">
              <label className="block text-[11px] font-medium uppercase tracking-wider text-slate-400">
                Project
              </label>
              {canWrite && (
                <button
                  onClick={() => setCreateProjOpen(true)}
                  className="inline-flex items-center gap-0.5 text-[11px] text-indigo-400 hover:text-indigo-300"
                >
                  <Plus className="h-3 w-3" /> New
                </button>
              )}
            </div>
            <select
              value={activeProject?.id ?? ''}
              onChange={(e) => setActiveProjectId(Number(e.target.value))}
              className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1.5 text-sm text-white focus:border-indigo-500 focus:outline-none"
            >
              {projects.length === 0 ? (
                <option value="">No projects yet</option>
              ) : (
                projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        {/* Navigation */}
        <nav className="flex-1 space-y-1 p-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </NavLink>
            );
          })}
        </nav>

        {/* Footer User */}
        <div className="border-t border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-medium text-white">{user?.fullName}</div>
              <div className="truncate text-xs text-slate-400">{user?.email}</div>
            </div>
            <button
              onClick={() => void logout()}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Environment Bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-6 py-3">
          <div className="flex items-center gap-3">
            <FolderGit2 className="h-4 w-4 text-slate-400" />
            <span className="text-sm font-semibold text-slate-800">
              {activeProject ? activeProject.name : 'Select or create a project'}
            </span>
            {activeProject && (
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                {activeProject.environments.map((env) => {
                  const selected = env.id === activeEnv?.id;
                  return (
                    <button
                      key={env.id}
                      onClick={() => setActiveEnvId(env.id)}
                      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-all ${
                        selected
                          ? env.isProduction
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {env.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-500">
            {activeEnv && (
              <>
                <Badge variant={activeEnv.isProduction ? 'rose' : 'sky'}>
                  {activeEnv.isProduction ? 'PRODUCTION' : activeEnv.envKey.toUpperCase()}
                </Badge>
                <span className="tabular-nums">Config v{activeEnv.configVersion}</span>
              </>
            )}
            {activeOrg?.role === 'VIEWER' && <Badge variant="amber">Read-only Viewer</Badge>}
            <a
              href="/api/v1/docs"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-600 hover:bg-slate-50"
            >
              <BarChart3 className="h-3.5 w-3.5" /> API Docs
            </a>
          </div>
        </header>

        <main className="flex-1 p-6">
          <Outlet />
        </main>
      </div>

      <Modal
        open={createProjOpen}
        title="Create New Project"
        onClose={() => setCreateProjOpen(false)}
      >
        <form onSubmit={handleCreateProject} className="space-y-4">
          {projErr && <ErrorBanner message={projErr} />}
          <div>
            <label className="block text-sm font-medium text-slate-700">Project Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={projName}
              onChange={(e) => setProjName(e.target.value)}
              placeholder="e.g. ShopSphere Web Store"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-700">Description</label>
            <textarea
              value={projDesc}
              onChange={(e) => setProjDesc(e.target.value)}
              rows={2}
              placeholder="Optional description of the application or service"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <p className="text-xs text-slate-500">
            Automatically provisions <strong>Development</strong>, <strong>Staging</strong>, and{' '}
            <strong>Production</strong> environments.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreateProjOpen(false)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {creating ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
