import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import { parseForensicAnalysisReport, type ForensicAnalysisReport } from "@/lib/forensic-engine";
import type { CaseStatus } from "@/lib/meetshield-data";
import type { UserRole } from "@/lib/rbac";
import type { MediaScanStatus, RetentionPolicy } from "@/lib/security";
import { rejectUnbackedWorkflowWrite } from "@/lib/workflow-persistence";

export const EVIDENCE_BUCKET = "meetshield-evidence";

export type ReviewDecisionType = "APPROVE" | "REJECT" | "FLAG" | "ESCALATE";

export type ReviewDecisionRecord = {
  id: string;
  decision: ReviewDecisionType;
  comment: string;
  reasonCode: string;
  reviewerId: string;
  reviewerName: string;
  reviewerRole: UserRole;
  previousStatus: CaseStatus;
  nextStatus: CaseStatus;
  reportSha256: string | null;
  createdAt: string;
};

export type CaseRetentionState = {
  policy: RetentionPolicy;
  legalHoldReason: string;
  expiresAt: string | null;
  retainedMediaPath: string | null;
  retainedMediaName: string | null;
  retainedMediaBytes: number;
  retainedMediaSha256: string | null;
  scanStatus: MediaScanStatus | "NOT_RETAINED";
  updatedAt: string;
  autoPurgedAt: string | null;
};

export type VaultAuditAction =
  | "forensic.analyzed"
  | "retention.updated"
  | "media.retained"
  | "media.purged"
  | "media.auto_expired"
  | "review.decided"
  | "report.exported";

export type VaultAuditEntry = {
  id: string;
  action: VaultAuditAction;
  actorId: string;
  actorName: string;
  actorRole: UserRole | "SYSTEM";
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
};

export type CaseVaultBundle = {
  forensicReport: ForensicAnalysisReport | null;
  legacyForensicReport: boolean;
  retention: CaseRetentionState;
  decisions: ReviewDecisionRecord[];
  auditTrail: VaultAuditEntry[];
};

const DEFAULT_RETENTION: CaseRetentionState = {
  policy: "ZERO_RETENTION",
  legalHoldReason: "",
  expiresAt: null,
  retainedMediaPath: null,
  retainedMediaName: null,
  retainedMediaBytes: 0,
  retainedMediaSha256: null,
  scanStatus: "NOT_RETAINED",
  updatedAt: new Date(0).toISOString(),
  autoPurgedAt: null,
};

function caseArtifactPath(userId: string, caseId: string, file: string) {
  return `${userId}/${caseId}/${file}`;
}

async function readJsonArtifact<T>(path: string): Promise<T | null> {
  const { data, error } = await supabase.storage.from(EVIDENCE_BUCKET).download(path);
  if (error) {
    if (error.statusCode === "404") return null;
    throw new Error(`Could not read case artifact "${path}": ${error.message}`);
  }
  if (!data) return null;
  try {
    const text = await data.text();
    return JSON.parse(text) as T;
  } catch (error) {
    throw new Error(
      error instanceof Error
        ? `Case artifact "${path}" is not valid JSON: ${error.message}`
        : `Case artifact "${path}" is not valid JSON.`,
    );
  }
}

export function computeExpiryIso(policy: RetentionPolicy, fromDate = new Date()): string | null {
  const msDay = 24 * 60 * 60 * 1000;
  switch (policy) {
    case "ZERO_RETENTION":
    case "LEGAL_HOLD":
      return null;
    case "30_DAYS":
      return new Date(fromDate.getTime() + 30 * msDay).toISOString();
    case "90_DAYS":
      return new Date(fromDate.getTime() + 90 * msDay).toISOString();
    case "1_YEAR":
      return new Date(fromDate.getTime() + 365 * msDay).toISOString();
  }
}

export function retentionPolicyLabel(policy: RetentionPolicy): string {
  switch (policy) {
    case "ZERO_RETENTION":
      return "Zero-Retention (On-device only)";
    case "30_DAYS":
      return "30-Day Retention Deadline (not scheduled)";
    case "90_DAYS":
      return "90-Day Retention Deadline (not scheduled)";
    case "1_YEAR":
      return "1-Year Retention Deadline (not scheduled)";
    case "LEGAL_HOLD":
      return "Legal Hold label (not enforced)";
  }
}

export async function appendVaultAuditEntry(
  userId: string,
  caseId: string,
  entry: Omit<VaultAuditEntry, "id" | "createdAt">,
): Promise<VaultAuditEntry[]> {
  void userId;
  void caseId;
  void entry;
  return rejectUnbackedWorkflowWrite();
}

export async function loadCaseVaultBundle(
  userId: string,
  caseId: string,
): Promise<CaseVaultBundle> {
  const [forensicReportRaw, retentionRaw, decisionsRaw, auditRaw] = await Promise.all([
    readJsonArtifact<unknown>(caseArtifactPath(userId, caseId, "forensic-report.json")),
    readJsonArtifact<CaseRetentionState>(caseArtifactPath(userId, caseId, "retention-policy.json")),
    readJsonArtifact<ReviewDecisionRecord[]>(
      caseArtifactPath(userId, caseId, "review-decisions.json"),
    ),
    readJsonArtifact<VaultAuditEntry[]>(caseArtifactPath(userId, caseId, "audit-trail.json")),
  ]);

  const forensicReport = parseForensicAnalysisReport(forensicReportRaw);
  const legacyForensicReport = forensicReportRaw !== null && forensicReport === null;
  const retention = retentionRaw ?? { ...DEFAULT_RETENTION, updatedAt: new Date().toISOString() };

  return {
    forensicReport,
    legacyForensicReport,
    retention,
    decisions: decisionsRaw ?? [],
    auditTrail: auditRaw ?? [],
  };
}

export function caseVaultQueryOptions(userId: string, caseId: string) {
  return queryOptions({
    queryKey: ["meetshield", "case-vault", userId, caseId],
    staleTime: 60_000,
    queryFn: () => loadCaseVaultBundle(userId, caseId),
  });
}

export async function saveForensicReportToVault(params: {
  userId: string;
  caseId: string;
  report: ForensicAnalysisReport;
}) {
  void params;
  return rejectUnbackedWorkflowWrite();
}

export async function updateRetentionPolicyInVault(params: {
  userId: string;
  caseId: string;
  policy: RetentionPolicy;
  legalHoldReason?: string | undefined;
  currentState: CaseRetentionState;
  actorName: string;
  actorRole: UserRole;
}): Promise<CaseRetentionState> {
  void params;
  return rejectUnbackedWorkflowWrite();
}

export async function retainMediaInPrivateVault(params: {
  userId: string;
  caseId: string;
  file: File;
  currentState: CaseRetentionState;
  actorName: string;
  actorRole: UserRole;
}): Promise<CaseRetentionState> {
  void params;
  return rejectUnbackedWorkflowWrite();
}

export async function purgeRetainedMediaFromVault(params: {
  userId: string;
  caseId: string;
  currentState: CaseRetentionState;
  actorName: string;
  actorRole: UserRole;
}): Promise<CaseRetentionState> {
  void params;
  return rejectUnbackedWorkflowWrite();
}

export function nextCaseStatusForDecision(decision: ReviewDecisionType): CaseStatus {
  switch (decision) {
    case "APPROVE":
    case "REJECT":
      return "CLOSED";
    case "FLAG":
    case "ESCALATE":
      return "PENDING_REVIEW";
  }
}

export async function recordReviewDecisionInVault(params: {
  userId: string;
  caseId: string;
  decision: ReviewDecisionType;
  comment: string;
  reasonCode: string;
  previousStatus: CaseStatus;
  reviewerName: string;
  reviewerRole: UserRole;
  reportSha256: string | null;
}): Promise<ReviewDecisionRecord[]> {
  void params;
  return rejectUnbackedWorkflowWrite();
}

export type VaultCaseSummary = {
  caseId: string;
  caseTitle: string;
  caseStatus: CaseStatus;
  retention: CaseRetentionState;
  hasForensicReport: boolean;
  latestDecision: ReviewDecisionRecord | null;
  auditCount: number;
};

export async function loadWorkspaceVaultInventory(
  userId: string,
  cases: { id: string; title: string; status: CaseStatus }[],
): Promise<VaultCaseSummary[]> {
  const results = await Promise.all(
    cases.map(async (c) => {
      const bundle = await loadCaseVaultBundle(userId, c.id);
      return {
        caseId: c.id,
        caseTitle: c.title,
        caseStatus: c.status,
        retention: bundle.retention,
        hasForensicReport: Boolean(bundle.forensicReport),
        latestDecision: bundle.decisions[0] ?? null,
        auditCount: bundle.auditTrail.length,
      };
    }),
  );
  return results;
}
