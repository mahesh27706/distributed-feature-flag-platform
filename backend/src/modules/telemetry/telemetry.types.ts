import { z } from 'zod';

export const TELEMETRY_EVENT_TYPES = ['EVALUATION', 'EXPOSURE', 'CONVERSION'] as const;
export type TelemetryEventType = (typeof TELEMETRY_EVENT_TYPES)[number];

export const telemetryEventInputSchema = z
  .object({
    eventId: z.string().min(8).max(36).optional(),
    eventType: z.enum(TELEMETRY_EVENT_TYPES),
    flagKey: z.string().min(1).max(100).optional(),
    userId: z.string().min(1).max(191),
    sessionId: z.string().min(1).max(128).optional(),
    eventName: z.string().min(1).max(120).optional(),
    value: z.unknown().optional(),
    properties: z.record(z.unknown()).optional(),
    sdkName: z.string().min(1).max(64).optional(),
    sdkVersion: z.string().min(1).max(32).optional(),
    occurredAt: z.string().datetime().optional()
  })
  .superRefine((ev, ctx) => {
    if ((ev.eventType === 'EVALUATION' || ev.eventType === 'EXPOSURE') && !ev.flagKey) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['flagKey'],
        message: `flagKey is required for ${ev.eventType} events`
      });
    }
    if (ev.eventType === 'CONVERSION' && !ev.eventName) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['eventName'],
        message: 'eventName is required for CONVERSION events'
      });
    }
  });

export type TelemetryEventInput = z.infer<typeof telemetryEventInputSchema>;

export interface NormalizedTelemetryEvent {
  eventUuid: string;
  organizationId: number;
  projectId: number;
  environmentId: number;
  featureFlagId: number | null;
  flagKey: string | null;
  eventType: TelemetryEventType;
  externalUserId: string;
  sessionId: string | null;
  eventName: string | null;
  value: unknown;
  properties: Record<string, unknown> | null;
  sdkName: string | null;
  sdkVersion: string | null;
  occurredAt: Date;
}

export interface IngestBatchResult {
  accepted: number;
  deduplicated: number;
  transport: 'direct' | 'kafka';
}
