import { Pool, RowDataPacket } from 'mysql2/promise';
import { NotFoundError } from '../../common/errors/app-error';

export interface OrganizationInsights {
  windowDays: number;
  workforce: {
    totalMembers: number;
    roles: { ADMIN: number; DEVELOPER: number; VIEWER: number };
    activeMembersLast7Days: number;
    topContributors: Array<{
      userId: number;
      fullName: string;
      email: string;
      changesCount: number;
    }>;
  };
  portfolio: {
    totalProjects: number;
    totalEnvironments: number;
    flags: {
      totalActive: number;
      enabled: number;
      disabled: number;
      archived: number;
      stale: number;
    };
    flagTypes: { BOOLEAN: number; STRING: number; NUMBER: number; JSON: number };
  };
  releaseVelocity: {
    rolloutChanges: number;
    killSwitchesTriggered: number;
    promotionsCount: number;
  };
  reachAndTraffic: {
    knownApplicationUsers: number;
    totalEvaluations: number;
    totalExposures: number;
    totalConversions: number;
    avgEvaluationLatencyMs: number | null;
  };
  projects: Array<{
    projectId: number;
    projectKey: string;
    name: string;
    environmentCount: number;
    activeFlags: number;
    enabledFlags: number;
    staleFlags: number;
    evaluations: number;
    exposures: number;
    conversions: number;
    avgLatencyMs: number | null;
  }>;
}

export interface ProjectInsights {
  windowDays: number;
  project: { id: number; name: string; projectKey: string };
  summary: {
    activeFlags: number;
    enabledFlags: number;
    staleFlagsCount: number;
    totalEvaluations: number;
    uniqueEvaluatedUsers: number;
    uniqueExposedUsers: number;
    totalConversions: number;
    avgEvaluationLatencyMs: number | null;
  };
  staleFlags: Array<{
    flagId: number;
    flagKey: string;
    environmentKey: string;
    staleAfterDays: number;
    updatedAt: string;
  }>;
  sdkClients: Array<{
    sdkName: string;
    sdkVersion: string;
    eventsCount: number;
    lastSeenAt: string;
  }>;
  flagFunnelMatrix: Array<{
    flagId: number;
    flagKey: string;
    environmentKey: string;
    isEnabled: boolean;
    rolloutPercentage: number;
    evaluations: number;
    exposures: number;
    uniqueExposedUsers: number;
    conversions: number;
    cohortConversionRate: number | null;
  }>;
  timeseries: Array<{
    date: string;
    evaluations: number;
    exposures: number;
    conversions: number;
  }>;
}

export interface FlagAnalytics {
  windowDays: number;
  flagId: number;
  flagKey: string;
  summary: {
    evaluations: number;
    exposures: number;
    uniqueExposedUsers: number;
    conversions: number;
    cohortConversionRate: number | null;
    avgLatencyMs: number | null;
  };
  reasonBreakdown: Array<{ reasonCode: string; count: number }>;
  timeseries: Array<{
    date: string;
    evaluations: number;
    exposures: number;
    conversions: number;
  }>;
}

export interface AnalyticsRepository {
  getOrganizationInsights(organizationId: number, windowDays: number): Promise<OrganizationInsights>;
  getProjectInsights(
    organizationId: number,
    projectId: number,
    windowDays: number,
    environmentId?: number
  ): Promise<ProjectInsights>;
  getFlagAnalytics(
    organizationId: number,
    flagId: number,
    windowDays: number
  ): Promise<FlagAnalytics>;
}

export class MySqlAnalyticsRepository implements AnalyticsRepository {
  constructor(private readonly pool: Pool) {}

  async getOrganizationInsights(
    organizationId: number,
    windowDays: number
  ): Promise<OrganizationInsights> {
    const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [memberRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_members,
         SUM(CASE WHEN om.role = 'ADMIN' THEN 1 ELSE 0 END) AS admin_count,
         SUM(CASE WHEN om.role = 'DEVELOPER' THEN 1 ELSE 0 END) AS dev_count,
         SUM(CASE WHEN om.role = 'VIEWER' THEN 1 ELSE 0 END) AS viewer_count,
         SUM(CASE WHEN pu.last_login_at >= ? THEN 1 ELSE 0 END) AS active_7d
       FROM organization_memberships om
       JOIN platform_users pu ON pu.id = om.platform_user_id
       WHERE om.organization_id = ?`,
      [sevenDaysAgo, organizationId]
    );

    const [contributorRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT pu.id AS user_id, pu.full_name, pu.email, COUNT(al.id) AS changes_count
       FROM audit_logs al
       JOIN platform_users pu ON pu.id = al.actor_user_id
       WHERE al.organization_id = ? AND al.created_at >= ?
       GROUP BY pu.id, pu.full_name, pu.email
       ORDER BY changes_count DESC
       LIMIT 5`,
      [organizationId, cutoff]
    );

    const [portfolioRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM projects WHERE organization_id = ? AND archived_at IS NULL) AS total_projects,
         (SELECT COUNT(*) FROM environments WHERE organization_id = ?) AS total_envs,
         SUM(CASE WHEN archived_at IS NULL THEN 1 ELSE 0 END) AS active_flags,
         SUM(CASE WHEN archived_at IS NULL AND is_enabled = TRUE THEN 1 ELSE 0 END) AS enabled_flags,
         SUM(CASE WHEN archived_at IS NULL AND is_enabled = FALSE THEN 1 ELSE 0 END) AS disabled_flags,
         SUM(CASE WHEN archived_at IS NOT NULL THEN 1 ELSE 0 END) AS archived_flags,
         SUM(CASE WHEN archived_at IS NULL AND is_permanent = FALSE AND TIMESTAMPDIFF(DAY, updated_at, NOW()) >= stale_after_days THEN 1 ELSE 0 END) AS stale_flags,
         SUM(CASE WHEN archived_at IS NULL AND flag_type = 'BOOLEAN' THEN 1 ELSE 0 END) AS type_boolean,
         SUM(CASE WHEN archived_at IS NULL AND flag_type = 'STRING' THEN 1 ELSE 0 END) AS type_string,
         SUM(CASE WHEN archived_at IS NULL AND flag_type = 'NUMBER' THEN 1 ELSE 0 END) AS type_number,
         SUM(CASE WHEN archived_at IS NULL AND flag_type = 'JSON' THEN 1 ELSE 0 END) AS type_json
       FROM feature_flags
       WHERE organization_id = ?`,
      [organizationId, organizationId, organizationId]
    );

    const [velocityRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM flag_rollouts WHERE organization_id = ? AND created_at >= ?) AS rollout_changes,
         (SELECT COUNT(*) FROM audit_logs WHERE organization_id = ? AND action = 'FLAG_KILL_SWITCH_TRIGGERED' AND created_at >= ?) AS kill_switches,
         (SELECT COUNT(*) FROM audit_logs WHERE organization_id = ? AND action = 'FLAG_PROMOTED' AND created_at >= ?) AS promotions`,
      [organizationId, cutoff, organizationId, cutoff, organizationId, cutoff]
    );

    const [trafficRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         (SELECT COUNT(*) FROM application_users WHERE organization_id = ?) AS app_users,
         (SELECT COUNT(*) FROM flag_evaluations WHERE organization_id = ? AND evaluated_at >= ?) AS eval_rows,
         (SELECT AVG(latency_ms) FROM flag_evaluations WHERE organization_id = ? AND evaluated_at >= ?) AS avg_latency,
         SUM(CASE WHEN event_type = 'EVALUATION' THEN 1 ELSE 0 END) AS tel_evals,
         SUM(CASE WHEN event_type = 'EXPOSURE' THEN 1 ELSE 0 END) AS exposures,
         SUM(CASE WHEN event_type = 'CONVERSION' THEN 1 ELSE 0 END) AS conversions
       FROM telemetry_events
       WHERE organization_id = ? AND occurred_at >= ?`,
      [organizationId, organizationId, cutoff, organizationId, cutoff, organizationId, cutoff]
    );

    const [projectRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         p.id AS project_id,
         p.project_key,
         p.name,
         (SELECT COUNT(*) FROM environments e WHERE e.project_id = p.id) AS env_count,
         (SELECT COUNT(*) FROM feature_flags f WHERE f.project_id = p.id AND f.archived_at IS NULL) AS active_flags,
         (SELECT COUNT(*) FROM feature_flags f WHERE f.project_id = p.id AND f.archived_at IS NULL AND f.is_enabled = TRUE) AS enabled_flags,
         (SELECT COUNT(*) FROM feature_flags f WHERE f.project_id = p.id AND f.archived_at IS NULL AND f.is_permanent = FALSE AND TIMESTAMPDIFF(DAY, f.updated_at, NOW()) >= f.stale_after_days) AS stale_flags,
         (SELECT COUNT(*) FROM flag_evaluations fe WHERE fe.project_id = p.id AND fe.evaluated_at >= ?) AS evals_count,
         (SELECT AVG(fe.latency_ms) FROM flag_evaluations fe WHERE fe.project_id = p.id AND fe.evaluated_at >= ?) AS avg_latency,
         (SELECT COUNT(*) FROM telemetry_events te WHERE te.project_id = p.id AND te.event_type = 'EXPOSURE' AND te.occurred_at >= ?) AS exposures_count,
         (SELECT COUNT(*) FROM telemetry_events te WHERE te.project_id = p.id AND te.event_type = 'CONVERSION' AND te.occurred_at >= ?) AS conversions_count
       FROM projects p
       WHERE p.organization_id = ? AND p.archived_at IS NULL
       ORDER BY p.id ASC`,
      [cutoff, cutoff, cutoff, cutoff, organizationId]
    );

    const m = memberRows[0] ?? {};
    const pf = portfolioRows[0] ?? {};
    const v = velocityRows[0] ?? {};
    const t = trafficRows[0] ?? {};

    const totalEvaluations = Math.max(Number(t.eval_rows ?? 0), Number(t.tel_evals ?? 0));

    return {
      windowDays,
      workforce: {
        totalMembers: Number(m.total_members ?? 0),
        roles: {
          ADMIN: Number(m.admin_count ?? 0),
          DEVELOPER: Number(m.dev_count ?? 0),
          VIEWER: Number(m.viewer_count ?? 0)
        },
        activeMembersLast7Days: Number(m.active_7d ?? 0),
        topContributors: contributorRows.map((r) => ({
          userId: Number(r.user_id),
          fullName: String(r.full_name),
          email: String(r.email),
          changesCount: Number(r.changes_count)
        }))
      },
      portfolio: {
        totalProjects: Number(pf.total_projects ?? 0),
        totalEnvironments: Number(pf.total_envs ?? 0),
        flags: {
          totalActive: Number(pf.active_flags ?? 0),
          enabled: Number(pf.enabled_flags ?? 0),
          disabled: Number(pf.disabled_flags ?? 0),
          archived: Number(pf.archived_flags ?? 0),
          stale: Number(pf.stale_flags ?? 0)
        },
        flagTypes: {
          BOOLEAN: Number(pf.type_boolean ?? 0),
          STRING: Number(pf.type_string ?? 0),
          NUMBER: Number(pf.type_number ?? 0),
          JSON: Number(pf.type_json ?? 0)
        }
      },
      releaseVelocity: {
        rolloutChanges: Number(v.rollout_changes ?? 0),
        killSwitchesTriggered: Number(v.kill_switches ?? 0),
        promotionsCount: Number(v.promotions ?? 0)
      },
      reachAndTraffic: {
        knownApplicationUsers: Number(t.app_users ?? 0),
        totalEvaluations,
        totalExposures: Number(t.exposures ?? 0),
        totalConversions: Number(t.conversions ?? 0),
        avgEvaluationLatencyMs:
          t.avg_latency === null || t.avg_latency === undefined
            ? null
            : Number(Number(t.avg_latency).toFixed(3))
      },
      projects: projectRows.map((r) => ({
        projectId: Number(r.project_id),
        projectKey: String(r.project_key),
        name: String(r.name),
        environmentCount: Number(r.env_count ?? 0),
        activeFlags: Number(r.active_flags ?? 0),
        enabledFlags: Number(r.enabled_flags ?? 0),
        staleFlags: Number(r.stale_flags ?? 0),
        evaluations: Number(r.evals_count ?? 0),
        exposures: Number(r.exposures_count ?? 0),
        conversions: Number(r.conversions_count ?? 0),
        avgLatencyMs:
          r.avg_latency === null || r.avg_latency === undefined
            ? null
            : Number(Number(r.avg_latency).toFixed(3))
      }))
    };
  }

  async getProjectInsights(
    organizationId: number,
    projectId: number,
    windowDays: number,
    environmentId?: number
  ): Promise<ProjectInsights> {
    const [projRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, name, project_key FROM projects WHERE organization_id = ? AND id = ? LIMIT 1`,
      [organizationId, projectId]
    );
    if (projRows.length === 0) {
      throw new NotFoundError('Project not found');
    }

    const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const envFilterSql = environmentId !== undefined ? 'AND f.environment_id = ?' : '';
    const envFilterParams = environmentId !== undefined ? [environmentId] : [];

    const [staleRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT f.id AS flag_id, f.flag_key, e.env_key, f.stale_after_days, f.updated_at
       FROM feature_flags f
       JOIN environments e ON e.id = f.environment_id
       WHERE f.organization_id = ? AND f.project_id = ? AND f.archived_at IS NULL
         ${envFilterSql}
         AND f.is_permanent = FALSE
         AND TIMESTAMPDIFF(DAY, f.updated_at, NOW()) >= f.stale_after_days
       ORDER BY f.updated_at ASC`,
      [organizationId, projectId, ...envFilterParams]
    );

    const [sdkRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         COALESCE(sdk_name, 'unknown') AS sdk_name,
         COALESCE(sdk_version, 'unknown') AS sdk_version,
         COUNT(*) AS events_count,
         MAX(occurred_at) AS last_seen_at
       FROM telemetry_events
       WHERE organization_id = ? AND project_id = ? AND occurred_at >= ?
         ${environmentId !== undefined ? 'AND environment_id = ?' : ''}
       GROUP BY sdk_name, sdk_version
       ORDER BY events_count DESC`,
      [organizationId, projectId, cutoff, ...envFilterParams]
    );

    const [matrixRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         f.id AS flag_id,
         f.flag_key,
         e.env_key,
         f.is_enabled,
         f.rollout_percentage,
         (SELECT COUNT(*) FROM flag_evaluations fe WHERE fe.feature_flag_id = f.id AND fe.evaluated_at >= ?) AS eval_count,
         (SELECT COUNT(*) FROM telemetry_events te WHERE te.feature_flag_id = f.id AND te.event_type = 'EXPOSURE' AND te.occurred_at >= ?) AS exposure_count,
         (SELECT COUNT(DISTINCT te.external_user_id) FROM telemetry_events te WHERE te.feature_flag_id = f.id AND te.event_type = 'EXPOSURE' AND te.occurred_at >= ?) AS unique_exposed_users,
         (SELECT COUNT(DISTINCT te.external_user_id) FROM telemetry_events te WHERE te.feature_flag_id = f.id AND te.event_type = 'CONVERSION' AND te.occurred_at >= ?) AS converted_users,
         (SELECT COUNT(*) FROM telemetry_events te WHERE te.feature_flag_id = f.id AND te.event_type = 'CONVERSION' AND te.occurred_at >= ?) AS conversion_count
       FROM feature_flags f
       JOIN environments e ON e.id = f.environment_id
       WHERE f.organization_id = ? AND f.project_id = ? AND f.archived_at IS NULL
         ${envFilterSql}
       ORDER BY e.sort_order ASC, f.flag_key ASC`,
      [cutoff, cutoff, cutoff, cutoff, cutoff, organizationId, projectId, ...envFilterParams]
    );

    const [summaryEvalRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(*) AS total_evals,
         COUNT(DISTINCT external_user_id) AS unique_eval_users,
         AVG(latency_ms) AS avg_latency
       FROM flag_evaluations
       WHERE organization_id = ? AND project_id = ? AND evaluated_at >= ?
         ${environmentId !== undefined ? 'AND environment_id = ?' : ''}`,
      [organizationId, projectId, cutoff, ...envFilterParams]
    );

    const [summaryTelRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         COUNT(DISTINCT CASE WHEN event_type = 'EXPOSURE' THEN external_user_id END) AS unique_exposed,
         SUM(CASE WHEN event_type = 'CONVERSION' THEN 1 ELSE 0 END) AS total_conversions
       FROM telemetry_events
       WHERE organization_id = ? AND project_id = ? AND occurred_at >= ?
         ${environmentId !== undefined ? 'AND environment_id = ?' : ''}`,
      [organizationId, projectId, cutoff, ...envFilterParams]
    );

    const [tsRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         DATE(occurred_at) AS day,
         SUM(CASE WHEN event_type = 'EVALUATION' THEN 1 ELSE 0 END) AS evaluations,
         SUM(CASE WHEN event_type = 'EXPOSURE' THEN 1 ELSE 0 END) AS exposures,
         SUM(CASE WHEN event_type = 'CONVERSION' THEN 1 ELSE 0 END) AS conversions
       FROM telemetry_events
       WHERE organization_id = ? AND project_id = ? AND occurred_at >= ?
         ${environmentId !== undefined ? 'AND environment_id = ?' : ''}
       GROUP BY DATE(occurred_at)
       ORDER BY day ASC`,
      [organizationId, projectId, cutoff, ...envFilterParams]
    );

    const se = summaryEvalRows[0] ?? {};
    const st = summaryTelRows[0] ?? {};

    return {
      windowDays,
      project: {
        id: Number(projRows[0].id),
        name: String(projRows[0].name),
        projectKey: String(projRows[0].project_key)
      },
      summary: {
        activeFlags: matrixRows.length,
        enabledFlags: matrixRows.filter((r) => Boolean(r.is_enabled)).length,
        staleFlagsCount: staleRows.length,
        totalEvaluations: Number(se.total_evals ?? 0),
        uniqueEvaluatedUsers: Number(se.unique_eval_users ?? 0),
        uniqueExposedUsers: Number(st.unique_exposed ?? 0),
        totalConversions: Number(st.total_conversions ?? 0),
        avgEvaluationLatencyMs:
          se.avg_latency === null || se.avg_latency === undefined
            ? null
            : Number(Number(se.avg_latency).toFixed(3))
      },
      staleFlags: staleRows.map((r) => ({
        flagId: Number(r.flag_id),
        flagKey: String(r.flag_key),
        environmentKey: String(r.env_key),
        staleAfterDays: Number(r.stale_after_days),
        updatedAt: new Date(r.updated_at).toISOString()
      })),
      sdkClients: sdkRows.map((r) => ({
        sdkName: String(r.sdk_name),
        sdkVersion: String(r.sdk_version),
        eventsCount: Number(r.events_count),
        lastSeenAt: new Date(r.last_seen_at).toISOString()
      })),
      flagFunnelMatrix: matrixRows.map((r) => {
        const uniqueExposed = Number(r.unique_exposed_users ?? 0);
        const convertedUsers = Number(r.converted_users ?? 0);
        return {
          flagId: Number(r.flag_id),
          flagKey: String(r.flag_key),
          environmentKey: String(r.env_key),
          isEnabled: Boolean(r.is_enabled),
          rolloutPercentage: Number(r.rollout_percentage),
          evaluations: Number(r.eval_count ?? 0),
          exposures: Number(r.exposure_count ?? 0),
          uniqueExposedUsers: uniqueExposed,
          conversions: Number(r.conversion_count ?? 0),
          cohortConversionRate:
            uniqueExposed > 0 ? Number((convertedUsers / uniqueExposed).toFixed(4)) : null
        };
      }),
      timeseries: tsRows.map((r) => ({
        date:
          r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10),
        evaluations: Number(r.evaluations ?? 0),
        exposures: Number(r.exposures ?? 0),
        conversions: Number(r.conversions ?? 0)
      }))
    };
  }

  async getFlagAnalytics(
    organizationId: number,
    flagId: number,
    windowDays: number
  ): Promise<FlagAnalytics> {
    const [flagRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT id, flag_key FROM feature_flags WHERE organization_id = ? AND id = ? LIMIT 1`,
      [organizationId, flagId]
    );
    if (flagRows.length === 0) {
      throw new NotFoundError('Feature flag not found');
    }

    const cutoff = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);

    const [evalRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total_evals, AVG(latency_ms) AS avg_latency
       FROM flag_evaluations
       WHERE organization_id = ? AND feature_flag_id = ? AND evaluated_at >= ?`,
      [organizationId, flagId, cutoff]
    );

    const [reasonRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT reason_code, COUNT(*) AS count
       FROM flag_evaluations
       WHERE organization_id = ? AND feature_flag_id = ? AND evaluated_at >= ?
       GROUP BY reason_code
       ORDER BY count DESC`,
      [organizationId, flagId, cutoff]
    );

    const [telRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         SUM(CASE WHEN event_type = 'EXPOSURE' THEN 1 ELSE 0 END) AS exposures,
         COUNT(DISTINCT CASE WHEN event_type = 'EXPOSURE' THEN external_user_id END) AS unique_exposed,
         SUM(CASE WHEN event_type = 'CONVERSION' THEN 1 ELSE 0 END) AS conversions,
         COUNT(DISTINCT CASE WHEN event_type = 'CONVERSION' THEN external_user_id END) AS converted_users
       FROM telemetry_events
       WHERE organization_id = ? AND feature_flag_id = ? AND occurred_at >= ?`,
      [organizationId, flagId, cutoff]
    );

    const [tsRows] = await this.pool.query<RowDataPacket[]>(
      `SELECT
         DATE(occurred_at) AS day,
         SUM(CASE WHEN event_type = 'EVALUATION' THEN 1 ELSE 0 END) AS evaluations,
         SUM(CASE WHEN event_type = 'EXPOSURE' THEN 1 ELSE 0 END) AS exposures,
         SUM(CASE WHEN event_type = 'CONVERSION' THEN 1 ELSE 0 END) AS conversions
       FROM telemetry_events
       WHERE organization_id = ? AND feature_flag_id = ? AND occurred_at >= ?
       GROUP BY DATE(occurred_at)
       ORDER BY day ASC`,
      [organizationId, flagId, cutoff]
    );

    const ev = evalRows[0] ?? {};
    const tel = telRows[0] ?? {};
    const uniqueExposed = Number(tel.unique_exposed ?? 0);
    const convertedUsers = Number(tel.converted_users ?? 0);

    return {
      windowDays,
      flagId: Number(flagRows[0].id),
      flagKey: String(flagRows[0].flag_key),
      summary: {
        evaluations: Number(ev.total_evals ?? 0),
        exposures: Number(tel.exposures ?? 0),
        uniqueExposedUsers: uniqueExposed,
        conversions: Number(tel.conversions ?? 0),
        cohortConversionRate:
          uniqueExposed > 0 ? Number((convertedUsers / uniqueExposed).toFixed(4)) : null,
        avgLatencyMs:
          ev.avg_latency === null || ev.avg_latency === undefined
            ? null
            : Number(Number(ev.avg_latency).toFixed(3))
      },
      reasonBreakdown: reasonRows.map((r) => ({
        reasonCode: String(r.reason_code),
        count: Number(r.count)
      })),
      timeseries: tsRows.map((r) => ({
        date:
          r.day instanceof Date ? r.day.toISOString().slice(0, 10) : String(r.day).slice(0, 10),
        evaluations: Number(r.evaluations ?? 0),
        exposures: Number(r.exposures ?? 0),
        conversions: Number(r.conversions ?? 0)
      }))
    };
  }
}
