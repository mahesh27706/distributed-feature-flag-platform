import crypto from 'node:crypto';
import { ResolvedSdkKeyContext } from '../evaluation/evaluation.repository';
import { TelemetryRepository } from './telemetry.repository';
import { TelemetryTransport } from './telemetry-pipeline';
import {
  IngestBatchResult,
  NormalizedTelemetryEvent,
  TelemetryEventInput
} from './telemetry.types';

export class TelemetryService {
  constructor(
    private readonly repo: TelemetryRepository,
    private readonly transport: TelemetryTransport
  ) {}

  async ingestEvents(
    sdkContext: ResolvedSdkKeyContext,
    inputs: TelemetryEventInput[]
  ): Promise<IngestBatchResult> {
    const flagKeys = inputs
      .map((i) => i.flagKey)
      .filter((k): k is string => typeof k === 'string' && k.length > 0);

    const flagIdMap = await this.repo.resolveFlagIdsByKeys(
      sdkContext.organizationId,
      sdkContext.environmentId,
      flagKeys
    );

    const normalized: NormalizedTelemetryEvent[] = inputs.map((input) => ({
      eventUuid: input.eventId ?? crypto.randomUUID(),
      organizationId: sdkContext.organizationId,
      projectId: sdkContext.projectId,
      environmentId: sdkContext.environmentId,
      featureFlagId: input.flagKey ? flagIdMap.get(input.flagKey) ?? null : null,
      flagKey: input.flagKey ?? null,
      eventType: input.eventType,
      externalUserId: input.userId.trim(),
      sessionId: input.sessionId ?? null,
      eventName: input.eventName ?? null,
      value: input.value,
      properties: input.properties ?? null,
      sdkName: input.sdkName ?? null,
      sdkVersion: input.sdkVersion ?? null,
      occurredAt: input.occurredAt ? new Date(input.occurredAt) : new Date()
    }));

    return this.transport.ingest(normalized);
  }

  async applyRetention(
    organizationId: number,
    retentionDays: number
  ): Promise<{ deletedTelemetry: number; deletedEvaluations: number }> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    return this.repo.pruneOlderThan(organizationId, cutoff);
  }
}
