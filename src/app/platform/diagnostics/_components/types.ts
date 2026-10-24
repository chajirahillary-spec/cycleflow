export type Severity = 'P0' | 'P1' | 'P2' | 'P3';

export interface IssueRow {
  id: string;
  title: string;
  source: string;
  area: string;
  severity: Severity;
  status: string;
  expected: boolean;
  routeKey: string | null;
  code: string | null;
  lastMessage: string;
  occurrenceCount: number;
  affectedUsersApprox: number;
  affectedBusinessIds: string[];
  firstSeenAt?: string;
  lastSeenAt?: string;
  snoozedUntil?: string | null;
  trend: number[];
}

export interface Breadcrumb {
  t: number;
  type: string;
  msg: string;
  data?: Record<string, string | number | boolean> | null;
}

export interface IssueEvent {
  id: string;
  ts?: string;
  businessId?: string | null;
  uidHash?: string | null;
  requestId?: string | null;
  routeKey?: string | null;
  path?: string | null;
  method?: string | null;
  status?: number | null;
  durationMs?: number | null;
  errorName?: string | null;
  message: string;
  stack?: string | null;
  digest?: string | null;
  userAgent?: string | null;
  breadcrumbs?: Breadcrumb[];
  external?: Record<string, unknown> | null;
  mpesa?: Record<string, unknown> | null;
  context?: Record<string, unknown> | null;
}

export interface IssueAction {
  id: string;
  actor: string;
  action: string;
  note?: string | null;
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  ts?: string;
}

export interface IssueDetail extends Omit<IssueRow, 'trend'> {
  trend: number[];
  resolution?: string;
  ignoredReason?: string;
  lastBusinessId?: string | null;
  severityLocked?: boolean;
}

export interface HealthData {
  generatedAt: string;
  captureEnabled: boolean;
  openBySeverity: Record<string, number>;
  openByArea: Record<string, number>;
  regressed: number;
  mpesa: {
    windowHours: number;
    total: number;
    byStatus: Record<string, number>;
    successRate: number | null;
    pending: number;
    systemErrors: number;
    needsReview: number;
    settleSecondsP50: number | null;
    settleSecondsP95: number | null;
    truncated: boolean;
  };
  providers: Record<string, { calls: number; failures: number; avgLatencyMs: number }>;
  detectors: {
    lastRunAt: string | null;
    ageMinutes: number | null;
    stale: boolean;
    findings: Record<string, number>;
    errors: string[];
  };
}

export interface DiagSettings {
  enabled: boolean;
  eventRetentionDays: number;
  stuckStkMinutes: number;
  stuckBookingHours: number;
  failureSpikeThreshold: number;
}

export type ProposalClass = 'A' | 'B' | 'C' | 'D';
export type ProposalRisk = 'low' | 'medium' | 'high' | 'money';
export type ProposalStatus = 'PROPOSED' | 'APPROVED' | 'REJECTED' | 'APPLYING' | 'APPLIED' | 'FAILED';

export interface UIProposal {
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
  };
  configInstructions?: string;
  codeDiff?: string;
  rollbackPlan: string;
  verificationPlan: string;
  proposalHash: string;
  status: ProposalStatus;
  approvedBy?: string;
  approvedAt?: string;
  appliedAt?: string;
  resultMessage?: string;
}

export interface UIDiagnosis {
  id: string;
  issueId: string;
  model: string;
  confidence: number;
  rootCause: string;
  evidence: string[];
  impact: string;
  classification: string;
  createdAt?: string;
}

