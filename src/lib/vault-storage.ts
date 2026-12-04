import { queryOptions } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";
import type { CaseStatus } from "@/lib/meetshield-data";
import type { UserRole } from "@/lib/rbac";
import {
  ReviewDecisionInputSchema,
  RetentionUpdateSchema,
  enforceRateLimit,
  inspectFileBeforeUse,
  sanitizeStorageFilename,
  type MediaScanStatus,
  type RetentionPolicy,
} from "@/lib/security";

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
  actorRole: UserRole;
  summary: string;
  metadata: Record<string, string | number | boolean | null>;
  createdAt: string;
};

export type CaseVaultBundle = {
  forensicReport: ForensicAnalysisReport | null;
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
  if (error || !data) return null;
  try {
    const text = await data.text();
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function writeJsonArtifact(path: string, payload: unknown): Promise<void> {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const { error } = await supabase.storage.from(EVIDENCE_BUCKET).upload(path, blob, {
    upsert: true,
    contentType: "application/json",
  });
  if (error) throw error;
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
      return "30-Day Auto-Expiry";
    case "90_DAYS":
      return "90-Day Auto-Expiry";
    case "1_YEAR":
      return "1-Year Compliance Archive";
    case "LEGAL_HOLD":
      return "Legal Hold (Expiry Suspended)";
  }
}

export async function appendVaultAuditEntry(
  userId: string,
  caseId: string,
  entry: Omit<VaultAuditEntry, "id" | "createdAt">,
): Promise<VaultAuditEntry[]> {
  const path = caseArtifactPath(userId, caseId, "audit-trail.json");
  const existing = (await readJsonArtifact<VaultAuditEntry[]>(path)) ?? [];
  const nextEntry: VaultAuditEntry = {
    ...entry,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  const updated = [nextEntry, ...existing].slice(0, 200);
  await writeJsonArtifact(path, updated);
  return updated;
}

export async function loadCaseVaultBundle(userId: string, caseId: string): Promise<CaseVaultBundle> {
  const [forensicReport, retentionRaw, decisionsRaw, auditRaw] = await Promise.all([
    readJsonArtifact<ForensicAnalysisReport>(caseArtifactPath(userId, caseId, "forensic-report.json")),
    readJsonArtifact<CaseRetentionState>(caseArtifactPath(userId, caseId, "retention-policy.json")),
    readJsonArtifact<ReviewDecisionRecord[]>(caseArtifactPath(userId, caseId, "review-decisions.json")),
    readJsonArtifact<VaultAuditEntry[]>(caseArtifactPath(userId, caseId, "audit-trail.json")),
  ]);

  let retention = retentionRaw ?? { ...DEFAULT_RETENTION, updatedAt: new Date().toISOString() };
  let auditTrail = auditRaw ?? [];

  // Enforce automatic retention expiry if deadline elapsed and not under Legal Hold
  if (
    retention.retainedMediaPath &&
    retention.policy !== "LEGAL_HOLD" &&
    retention.expiresAt &&
    new Date(retention.expiresAt).getTime() <= Date.now()
  ) {
    await supabase.storage.from(EVIDENCE_BUCKET).remove([retention.retainedMediaPath]);
    const now = new Date().toISOString();
    retention = {
      ...retention,
      retainedMediaPath: null,
      retainedMediaName: null,
      retainedMediaBytes: 0,
      scanStatus: "NOT_RETAINED",
      autoPurgedAt: now,
      updatedAt: now,
    };
    await writeJsonArtifact(caseArtifactPath(userId, caseId, "retention-policy.json"), retention);
    auditTrail = await appendVaultAuditEntry(userId, caseId, {
      action: "media.auto_expired",
      actorId: userId,
      actorName: "Retention Enforcer",
      actorRole: "ADMIN",
      summary: `Automatically purged expired evidence media under ${retentionPolicyLabel(retention.policy)}.`,
      metadata: { policy: retention.policy, purgedAt: now },
    });
  }

  return {
    forensicReport,
    retention,
    decisions: decisionsRaw ?? [],
    auditTrail,
  };
}

export function caseVaultQueryOptions(userId: string, caseId: string) {
  return queryOptions({
    queryKey: ["meetshield", "case-vault", userId, caseId],
    queryFn: () => loadCaseVaultBundle(userId, caseId),
  });
}

export async function saveForensicReportToVault(params: {
  userId: string;
  caseId: string;
  report: ForensicAnalysisReport;
  actorName: string;
  actorRole: UserRole;
}) {
  enforceRateLimit(`vault:forensic:${params.userId}`, 15, 60_000);
  await writeJsonArtifact(caseArtifactPath(params.userId, params.caseId, "forensic-report.json"), params.report);
  await appendVaultAuditEntry(params.userId, params.caseId, {
    action: "forensic.analyzed",
    actorId: params.userId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Completed on-device forensic scan (${params.report.overallConfidence}% confidence · ${params.report.riskLevel}).`,
    metadata: {
      reportId: params.report.reportId,
      confidence: params.report.overallConfidence,
      riskLevel: params.report.riskLevel,
      sha256: params.report.sha256,
    },
  });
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
  enforceRateLimit(`vault:retention:${params.userId}`, 25, 60_000);
  const parsed = RetentionUpdateSchema.parse({
    policy: params.policy,
    legalHoldReason: params.legalHoldReason,
  });

  const now = new Date();
  let nextState: CaseRetentionState = {
    ...params.currentState,
    policy: parsed.policy,
    legalHoldReason: parsed.policy === "LEGAL_HOLD" ? parsed.legalHoldReason ?? "" : "",
    expiresAt: computeExpiryIso(parsed.policy, now),
    updatedAt: now.toISOString(),
  };

  // Switching to ZERO_RETENTION immediately purges any previously retained media blob
  if (parsed.policy === "ZERO_RETENTION" && nextState.retainedMediaPath) {
    await supabase.storage.from(EVIDENCE_BUCKET).remove([nextState.retainedMediaPath]);
    nextState = {
      ...nextState,
      retainedMediaPath: null,
      retainedMediaName: null,
      retainedMediaBytes: 0,
      retainedMediaSha256: null,
      scanStatus: "NOT_RETAINED",
    };
  }

  await writeJsonArtifact(caseArtifactPath(params.userId, params.caseId, "retention-policy.json"), nextState);
  await appendVaultAuditEntry(params.userId, params.caseId, {
    action: "retention.updated",
    actorId: params.userId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Retention policy set to ${retentionPolicyLabel(parsed.policy)}.`,
    metadata: {
      policy: parsed.policy,
      expiresAt: nextState.expiresAt,
      legalHoldReason: nextState.legalHoldReason || null,
    },
  });

  return nextState;
}

export async function retainMediaInPrivateVault(params: {
  userId: string;
  caseId: string;
  file: File;
  currentState: CaseRetentionState;
  actorName: string;
  actorRole: UserRole;
}): Promise<CaseRetentionState> {
  enforceRateLimit(`vault:upload:${params.userId}`, 10, 60_000);
  const scan = await inspectFileBeforeUse(params.file, "media");
  if (scan.status !== "CLEAN") {
    throw new Error(scan.rejectionReason || "Upload blocked by virus-scan & magic-byte inspection.");
  }

  const safeName = sanitizeStorageFilename(params.file.name);
  const mediaPath = caseArtifactPath(params.userId, params.caseId, `media/${Date.now()}-${safeName}`);

  if (params.currentState.retainedMediaPath) {
    await supabase.storage.from(EVIDENCE_BUCKET).remove([params.currentState.retainedMediaPath]);
  }

  const { error } = await supabase.storage.from(EVIDENCE_BUCKET).upload(mediaPath, params.file, {
    upsert: true,
    contentType: params.file.type || "application/octet-stream",
  });
  if (error) throw error;

  const nextPolicy: RetentionPolicy =
    params.currentState.policy === "ZERO_RETENTION" ? "30_DAYS" : params.currentState.policy;
  const now = new Date();
  const nextState: CaseRetentionState = {
    ...params.currentState,
    policy: nextPolicy,
    expiresAt: computeExpiryIso(nextPolicy, now),
    retainedMediaPath: mediaPath,
    retainedMediaName: params.file.name,
    retainedMediaBytes: params.file.size,
    retainedMediaSha256: scan.sha256,
    scanStatus: scan.status,
    autoPurgedAt: null,
    updatedAt: now.toISOString(),
  };

  await writeJsonArtifact(caseArtifactPath(params.userId, params.caseId, "retention-policy.json"), nextState);
  await appendVaultAuditEntry(params.userId, params.caseId, {
    action: "media.retained",
    actorId: params.userId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Retained media artifact "${params.file.name}" (${(params.file.size / 1024).toFixed(1)} KB, scan: ${scan.status}).`,
    metadata: {
      sha256: scan.sha256,
      bytes: params.file.size,
      scanStatus: scan.status,
      policy: nextPolicy,
    },
  });

  return nextState;
}

export async function purgeRetainedMediaFromVault(params: {
  userId: string;
  caseId: string;
  currentState: CaseRetentionState;
  actorName: string;
  actorRole: UserRole;
}): Promise<CaseRetentionState> {
  enforceRateLimit(`vault:purge:${params.userId}`, 15, 60_000);
  if (params.currentState.retainedMediaPath) {
    const { error } = await supabase.storage
      .from(EVIDENCE_BUCKET)
      .remove([params.currentState.retainedMediaPath]);
    if (error) throw error;
  }

  const removedName = params.currentState.retainedMediaName ?? "retained artifact";
  const nextState: CaseRetentionState = {
    ...params.currentState,
    retainedMediaPath: null,
    retainedMediaName: null,
    retainedMediaBytes: 0,
    retainedMediaSha256: null,
    scanStatus: "NOT_RETAINED",
    updatedAt: new Date().toISOString(),
  };

  await writeJsonArtifact(caseArtifactPath(params.userId, params.caseId, "retention-policy.json"), nextState);
  await appendVaultAuditEntry(params.userId, params.caseId, {
    action: "media.purged",
    actorId: params.userId,
    actorName: params.actorName,
    actorRole: params.actorRole,
    summary: `Manually purged retained media "${removedName}" from private vault.`,
    metadata: { removedName },
  });

  return nextState;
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
  enforceRateLimit(`vault:review:${params.userId}`, 25, 60_000);
  const parsed = ReviewDecisionInputSchema.parse({
    decision: params.decision,
    comment: params.comment,
    reasonCode: params.reasonCode,
  });

  const nextStatus = nextCaseStatusForDecision(parsed.decision);
  const decisionsPath = caseArtifactPath(params.userId, params.caseId, "review-decisions.json");
  const existing = (await readJsonArtifact<ReviewDecisionRecord[]>(decisionsPath)) ?? [];

  const record: ReviewDecisionRecord = {
    id: crypto.randomUUID(),
    decision: parsed.decision,
    comment: parsed.comment,
    reasonCode: parsed.reasonCode,
    reviewerId: params.userId,
    reviewerName: params.reviewerName,
    reviewerRole: params.reviewerRole,
    previousStatus: params.previousStatus,
    nextStatus,
    reportSha256: params.reportSha256,
    createdAt: new Date().toISOString(),
  };

  const updated = [record, ...existing].slice(0, 100);
  await writeJsonArtifact(decisionsPath, updated);

  // Sync authoritative case status to Postgres (also triggers case_audit_events!)
  if (nextStatus !== params.previousStatus) {
    const { error } = await supabase
      .from("cases")
      .update({ status: nextStatus })
      .eq("id", params.caseId);
    if (error) throw error;
  }

  await appendVaultAuditEntry(params.userId, params.caseId, {
    action: "review.decided",
    actorId: params.userId,
    actorName: params.reviewerName,
    actorRole: params.reviewerRole,
    summary: `Recorded disposition: ${parsed.decision} (${parsed.reasonCode}).`,
    metadata: {
      decision: parsed.decision,
      reasonCode: parsed.reasonCode,
      nextStatus,
    },
  });

  return updated;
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
