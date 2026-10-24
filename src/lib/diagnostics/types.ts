/**
 * Shared types for the CycleFlow self-diagnosing error system.
 * These types are safe to import from both server and client code (no Node-only imports).
 */

export type IssueSource = 'server' | 'client' | 'firestore' | 'external' | 'detector' | 'cron';

export type IssueArea =
  | 'mpesa'
  | 'payments'
  | 'bookings'
  | 'loyalty'
  | 'auth'
  | 'portal'
  | 'cms'
  | 'platform'
  | 'fleet'
  | 'pos'
  | 'cron'
  | 'other';

export type IssueSeverity = 'P0' | 'P1' | 'P2' | 'P3';

export type IssueStatus =
  | 'NEW'
  | 'TRIAGED'
  | 'DIAGNOSED'
  | 'NEEDS_INFO'
  | 'PROPOSED'
  | 'APPROVED'
  | 'REJECTED'
  | 'SNOOZED'
  | 'APPLYING'
  | 'FAILED_TO_APPLY'
  | 'VERIFYING'
  | 'RESOLVED'
  | 'REGRESSED'
  | 'IGNORED';

/** Open = still needs attention from the Super Admin. */
export const OPEN_ISSUE_STATUSES: IssueStatus[] = [
  'NEW',
  'TRIAGED',
  'DIAGNOSED',
  'NEEDS_INFO',
  'PROPOSED',
  'APPROVED',
  'APPLYING',
  'FAILED_TO_APPLY',
  'VERIFYING',
  'REGRESSED',
];

export interface Breadcrumb {
  /** ms since epoch */
  t: number;
  /** nav | click | fetch | error | log */
  type: 'nav' | 'click' | 'fetch' | 'error' | 'log';
  /** Short, redacted description (never form values). */
  msg: string;
  data?: Record<string, string | number | boolean | null>;
}

/** What callers (server helpers, telemetry route, detectors) pass to ingest(). */
export interface RawErrorEvent {
  source: IssueSource;
  message: string;
  errorName?: string;
  stack?: string;
  digest?: string;
  /** Logical route key, e.g. `portal.mpesa.stkpush` or `/app/api/portal/[slug]/payments/mpesa/route`. */
  routeKey?: string;
  routePath?: string;
  /** Request path (will be redacted), e.g. `/api/payments/stk-callback/<token>`. */
  path?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  businessId?: string;
  /** Raw uid — hashed before storage, never stored in plain text. */
  uid?: string;
  requestId?: string;
  userAgent?: string;
  area?: IssueArea;
  severity?: IssueSeverity;
  /** Stable machine code, e.g. `MPESA_CALLBACK_PROCESSING_FAILED`, used in the fingerprint. */
  code?: string;
  breadcrumbs?: Breadcrumb[];
  external?: { provider: string; endpoint?: string; code?: string | number; httpStatus?: number };
  mpesa?: { checkoutRequestId?: string; resultCode?: number; txStatus?: string };
  /** Extra structured context (redacted deeply before storage). */
  context?: Record<string, unknown>;
  /** Detector-only: stable key so the same finding de-dupes (e.g. the tx id bucket). */
  detectorKey?: string;
}

export interface IngestResult {
  ok: boolean;
  fingerprint?: string;
  skipped?: 'disabled' | 'noise' | 'circuit_open' | 'throttled' | 'error';
  issueCreated?: boolean;
}

export const DIAGNOSTICS_COLLECTIONS = {
  issues: 'errorIssues',
  events: 'errorEvents',
  diagnoses: 'errorDiagnoses',
  proposals: 'errorProposals',
  actions: 'errorActions',
  /** NOT `systemSettings` — that collection is publicly readable in firestore.rules. */
  settings: 'diagnosticsConfig',
  providerMetrics: 'providerMetrics',
} as const;

export const DIAGNOSTICS_SETTINGS_DOC = 'settings';

export interface DiagnosticsSettings {
  /** Master kill switch for capture + detectors. */
  enabled: boolean;
  /** Retention of raw events, days. */
  eventRetentionDays: number;
  /** Detector thresholds. */
  stuckStkMinutes: number;
  stuckBookingHours: number;
  failureSpikeThreshold: number;
}

export const DEFAULT_DIAGNOSTICS_SETTINGS: DiagnosticsSettings = {
  enabled: true,
  eventRetentionDays: 30,
  stuckStkMinutes: 5,
  stuckBookingHours: 1,
  failureSpikeThreshold: 5,
};

export type ProposalClass = 'A' | 'B' | 'C' | 'D';
export type ProposalRisk = 'low' | 'medium' | 'high' | 'money';
export type ProposalStatus = 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'APPLYING' | 'APPLIED' | 'FAILED';

export interface ErrorProposal {
  id: string;
  issueId: string;
  class: ProposalClass;
  title: string;
  rationale: string;
  risk: ProposalRisk;
  steps: string[];
  playbookId?: string;
  playbookParams?: Record<string, unknown>;
  dataPatch?: {
    collection: string;
    docId: string;
    updates: Record<string, unknown>;
    dryRunDiff?: string;
  };
  configInstructions?: string;
  codeDiff?: string;
  rollbackPlan: string;
  verificationPlan: string;
  proposalHash: string;
  status: ProposalStatus;
  approvedBy?: string;
  approvedAt?: unknown;
  appliedAt?: unknown;
  resultMessage?: string;
}

export interface ErrorDiagnosis {
  id: string;
  issueId: string;
  model: string;
  confidence: number;
  rootCause: string;
  evidence: string[];
  impact: string;
  classification: string;
  proposals: ErrorProposal[];
  createdAt: unknown;
}

