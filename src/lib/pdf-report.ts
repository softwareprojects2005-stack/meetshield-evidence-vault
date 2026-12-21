import type { EvidenceBundle } from "@/lib/forensic/evidence-schema";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";
import type { CaseRecord } from "@/lib/meetshield-data";
import { formatNumber, formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { getRoleMeta, parseUserRole, type UserRole } from "@/lib/rbac";
import { retentionPolicyLabel, type CaseVaultBundle } from "@/lib/vault-storage";

export type PdfReportInput = {
  caseRecord: CaseRecord;
  caseReference: string;
  vault: CaseVaultBundle;
  sessionReport?: ForensicAnalysisReport | null | undefined;
  sessionEvidenceBundle?: EvidenceBundle | null | undefined;
  investigator: {
    name: string;
    email: string;
    role: UserRole;
    badgeId: string;
    organization?: string | undefined;
    language: SupportedLanguage;
    timezone: string;
  };
};

export async function generateForensicPdfBlob(
  input: PdfReportInput,
): Promise<{ blob: Blob; fileName: string }> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 42;
  const contentWidth = pageWidth - margin * 2;
  let y = 0;

  const fmtTime = (iso: string) =>
    formatTimestamp(iso, {
      language: input.investigator.language,
      timezone: input.investigator.timezone,
    });

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 54) {
      doc.addPage();
      y = 48;
    }
  };

  // Header Banner
  doc.setFillColor(14, 24, 38);
  doc.rect(0, 0, pageWidth, 88, "F");
  doc.setFillColor(20, 184, 166);
  doc.rect(0, 84, pageWidth, 4, "F");

  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(17);
  doc.text("MEETSHIELD CASE SUMMARY", margin, 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(148, 226, 213);
  doc.text("EXPLORATORY MEASUREMENTS & CASE DATA SNAPSHOT", margin, 54);

  doc.setTextColor(203, 213, 225);
  doc.setFontSize(9);
  doc.text(`Case Ref: ${input.caseReference}`, pageWidth - margin, 36, { align: "right" });
  doc.text(`Generated: ${fmtTime(new Date().toISOString())}`, pageWidth - margin, 52, {
    align: "right",
  });
  doc.text(`Classification: PRIVATE / CASE-OWNER SCOPED`, pageWidth - margin, 68, {
    align: "right",
  });

  y = 112;

  // Section Helper
  const drawSectionTitle = (title: string) => {
    ensureSpace(34);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(title.toUpperCase(), margin, y);
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y + 5, pageWidth - margin, y + 5);
    y += 20;
    doc.setTextColor(30, 41, 59);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
  };

  const drawKeyValue = (label: string, value: string) => {
    ensureSpace(18);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(71, 85, 105);
    doc.text(`${label}:`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(15, 23, 42);
    const wrapped = doc.splitTextToSize(value || "—", contentWidth - 145);
    doc.text(wrapped, margin + 145, y);
    y += Math.max(15, wrapped.length * 13);
  };

  // 1. Case & Investigator Metadata
  drawSectionTitle("1. Case & Investigator Metadata");
  drawKeyValue("Case Title", input.caseRecord.title);
  drawKeyValue("Case Reference", `${input.caseReference} (${input.caseRecord.id})`);
  drawKeyValue("Current Status", input.caseRecord.status);
  drawKeyValue("Created At", fmtTime(input.caseRecord.created_at));
  drawKeyValue(
    "Incident Summary",
    input.caseRecord.source_context || "No incident summary provided.",
  );
  drawKeyValue(
    "Investigator",
    `${input.investigator.name} (${getRoleMeta(input.investigator.role).label} · Badge ${input.investigator.badgeId})`,
  );
  drawKeyValue("Investigator Email", input.investigator.email);
  if (input.investigator.organization) {
    drawKeyValue("Organization", input.investigator.organization);
  }
  drawKeyValue("Reporting Timezone", input.investigator.timezone);
  drawKeyValue(
    "Record integrity",
    "This client-generated PDF is a snapshot, not a chain-of-custody record. Workflow JSON stored in Supabase Storage can be edited by the case owner and is not tamper-evident.",
  );
  y += 8;

  // 2. Forensic Analysis Summary
  drawSectionTitle("2. On-Device Signal Measurements");
  const report = input.vault.forensicReport ?? input.sessionReport ?? null;
  const reportOriginLabel = input.vault.forensicReport
    ? "Exploratory Storage snapshot (unverified)"
    : input.sessionReport
      ? "Browser-session only (not persisted to Cloud)"
      : null;
  if (report) {
    drawKeyValue("Report ID", report.reportId);
    if (reportOriginLabel) drawKeyValue("Record Source", reportOriginLabel);
    drawKeyValue("Analysis outcome", report.interpretation.outcome);
    const sizeKb = formatNumber(report.fileSizeBytes / 1024, input.investigator.language, {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    });
    drawKeyValue("Media File", `${report.fileName} (${sizeKb} KB · ${report.mimeType})`);
    drawKeyValue("Media SHA-256", report.sha256);
    drawKeyValue("Structural file check", `${report.scanResult.status} (not malware-scanned)`);
    drawKeyValue(
      "Technical quality status",
      `${report.quality.status} (${report.quality.rulesVersion})`,
    );
    for (const finding of report.quality.findings) {
      drawKeyValue(`Quality ${finding.severity.toLowerCase()}`, finding.message);
    }
    drawKeyValue("Average video luminance", `${report.measurements.averageLuminance} / 255`);
    drawKeyValue(
      "Average frame edge difference",
      `${report.measurements.averageFrameEdgeDifference}`,
    );
    drawKeyValue(
      "Mean sampled frame-to-frame pixel change",
      report.quality.video.averageSampledMotion === null
        ? "Unavailable"
        : `${formatNumber(
            report.quality.video.averageSampledMotion * 100,
            input.investigator.language,
            {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            },
          )}% normalized luminance change`,
    );
    drawKeyValue(
      "Sampled audio RMS range",
      report.measurements.sampledAudioDynamicRangeDb === null
        ? "Unavailable"
        : `Approximately ${report.measurements.sampledAudioDynamicRangeDb} dB`,
    );
    drawKeyValue(
      "Normalized-window activity correlation (not AV sync)",
      report.measurements.activityCorrelation === null
        ? "Unavailable"
        : `${report.measurements.activityCorrelation}`,
    );
    drawKeyValue(
      "AV synchronization",
      `Unavailable: ${report.interpretation.audioVideoSynchronization.reason}`,
    );
    drawKeyValue("rPPG", `Unavailable: ${report.interpretation.rPPG.reason}`);
    drawKeyValue("Interpretation limits", report.interpretation.limitations.join(" "));
    drawKeyValue("Timestamp mapping", report.sampling.videoTimestampBasis);
    drawKeyValue("Audio timestamp mapping", report.sampling.audioTimestampBasis);
    drawKeyValue("Correlation sampling basis", report.sampling.activityCorrelationBasis);
    drawKeyValue("Engine", `${report.engineVersion} (${report.processingMode})`);
    if (input.sessionEvidenceBundle) {
      const evidence = input.sessionEvidenceBundle.evidence;
      const availableCount = evidence.filter((item) => item.status === "AVAILABLE").length;
      const inconclusiveCount = evidence.filter((item) => item.status === "INCONCLUSIVE").length;
      const insufficientCount = evidence.filter(
        (item) => item.status === "INSUFFICIENT_QUALITY",
      ).length;
      const unavailableCount = evidence.filter((item) => item.status === "UNAVAILABLE").length;
      const outcomes =
        input.sessionEvidenceBundle.ruleTraces.map((trace) => trace.outcome).join(", ") || "NONE";
      drawKeyValue(
        `Evidence Contract (${input.sessionEvidenceBundle.schemaVersion})`,
        `${evidence.length} browser-session records (${availableCount} available, ${inconclusiveCount} inconclusive, ${insufficientCount} insufficient quality, ${unavailableCount} unavailable); rule trace outcomes: ${outcomes}`,
      );
      const methodVersions = Array.from(
        new Set(
          evidence.map(
            (item) =>
              `${item.branch}: ${item.method.id}@${item.method.version} (${item.method.evaluationStatus}); engine ${item.engine.id}@${item.engine.version}; preprocessing ${item.preprocessing.id}@${item.preprocessing.version}`,
          ),
        ),
      ).sort();
      const displayedMethods = methodVersions.slice(0, 12);
      drawKeyValue(
        "Evidence method and engine versions",
        `${displayedMethods.join("; ") || "No versioned method records."}${methodVersions.length > displayedMethods.length ? `; ${methodVersions.length - displayedMethods.length} additional versions omitted` : ""}`,
      );
      const traces = input.sessionEvidenceBundle.ruleTraces;
      for (const trace of traces.slice(0, 20)) {
        const conditions = trace.conditions
          .slice(0, 8)
          .map((condition) => `${condition.id}=${condition.evaluation}`)
          .join(", ");
        const abstentionReasons = trace.abstentionReasons.slice(0, 4).join(" ");
        const details = [
          `${trace.outcome}. ${trace.explanation}`,
          `Input evidence records: ${trace.inputEvidenceIds.length}.`,
          conditions ? `Conditions: ${conditions}.` : "",
          abstentionReasons ? `Abstention: ${abstentionReasons}` : "",
        ]
          .filter(Boolean)
          .join(" ");
        drawKeyValue(`Rule ${trace.ruleId} v${trace.ruleVersion}`, details);
      }
      if (traces.length > 20) {
        drawKeyValue(
          "Additional rule traces",
          `${traces.length - 20} omitted from this PDF summary.`,
        );
      }
    }
  } else {
    drawKeyValue(
      "Signal Sampling",
      input.vault.legacyForensicReport
        ? "A legacy report was omitted because its authenticity metrics are unsupported. Re-run the current sampler."
        : "No current on-device signal sample has been saved for this case yet.",
    );
  }
  y += 8;

  // 3. Evidence Timeline
  if (report && report.timeline.length > 0) {
    drawSectionTitle("3. Evidence Timeline Samples");
    ensureSpace(24);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 10, contentWidth, 18, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text("VIDEO / AUDIO TIME", margin + 6, y + 2);
    doc.text("AUDIO", margin + 104, y + 2);
    doc.text("FRAME", margin + 142, y + 2);
    doc.text("OBSERVATION", margin + 178, y + 2);
    y += 16;

    doc.setFont("helvetica", "normal");
    for (const evt of report.timeline.slice(0, 14)) {
      ensureSpace(18);
      doc.setTextColor(15, 23, 42);
      const sourceTimes = `V ${evt.timestampSec}s / A ${evt.audioTimestampSec === null ? "N/A" : `${evt.audioTimestampSec}s`}`;
      doc.text(sourceTimes, margin + 6, y);
      doc.text(evt.audioEnergy === null ? "N/A" : `${evt.audioEnergy}/100`, margin + 104, y);
      doc.text(evt.frameChange === null ? "N/A" : `${evt.frameChange}/100`, margin + 142, y);
      const obsLines = doc.splitTextToSize(`${evt.label}: ${evt.detail}`, contentWidth - 180);
      doc.text(obsLines, margin + 178, y);
      y += Math.max(14, obsLines.length * 11) + 2;
    }
    y += 8;
  }

  // 4. Media Retention & Custody Controls
  drawSectionTitle("4. Media Retention Metadata Snapshot");
  const ret = input.vault.retention;
  drawKeyValue("Retention Policy", retentionPolicyLabel(ret.policy));
  drawKeyValue(
    "Recorded expiry deadline",
    ret.expiresAt ? fmtTime(ret.expiresAt) : "No deadline recorded",
  );
  drawKeyValue("Expiry enforcement", "No scheduled server-side expiry is configured or verified.");
  if (ret.legalHoldReason) {
    drawKeyValue("Legal Hold Reason", ret.legalHoldReason);
  }
  drawKeyValue(
    "Vault Media Artifact",
    ret.retainedMediaName
      ? `${ret.retainedMediaName} (${formatNumber(ret.retainedMediaBytes / 1024, input.investigator.language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB · Scan: ${ret.scanStatus})`
      : "None retained in cloud storage (zero-egress local analysis only)",
  );
  if (ret.retainedMediaSha256) {
    drawKeyValue("Retained SHA-256", ret.retainedMediaSha256);
  }
  y += 8;

  // 5. Review Decisions
  drawSectionTitle("5. Stored Review Decision Snapshot (Unverified)");
  if (input.vault.decisions.length > 0) {
    for (const dec of input.vault.decisions.slice(0, 8)) {
      ensureSpace(44);
      const reviewerRole = parseUserRole(dec.reviewerRole);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(15, 23, 42);
      doc.text(
        `${dec.decision} · ${dec.reasonCode} (${dec.previousStatus} -> ${dec.nextStatus})`,
        margin,
        y,
      );
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Reviewer: ${dec.reviewerName} (${reviewerRole ? getRoleMeta(reviewerRole).label : "Unknown role (unverified)"}) · ${fmtTime(dec.createdAt)}`,
        margin,
        y,
      );
      y += 13;
      if (dec.comment) {
        const commentLines = doc.splitTextToSize(`Rationale: ${dec.comment}`, contentWidth);
        doc.setTextColor(30, 41, 59);
        doc.text(commentLines, margin, y);
        y += commentLines.length * 12 + 4;
      }
    }
  } else {
    drawKeyValue("Review Decisions", "No entries in the current unverified Storage snapshot.");
  }
  y += 8;

  // 6. Audit Log Trail
  drawSectionTitle("6. Stored Activity Snapshot (Unverified)");
  if (input.vault.auditTrail.length > 0) {
    for (const entry of input.vault.auditTrail.slice(0, 12)) {
      ensureSpace(26);
      const actorRole = parseUserRole(entry.actorRole);
      const actorRoleLabel =
        entry.actorRole === "SYSTEM"
          ? "System"
          : actorRole
            ? getRoleMeta(actorRole).label
            : "Unknown role (unverified)";
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(
        `${fmtTime(entry.createdAt)} · ${entry.action} · ${entry.actorName} (${actorRoleLabel})`,
        margin,
        y,
      );
      y += 11;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(15, 23, 42);
      const lines = doc.splitTextToSize(entry.summary, contentWidth);
      doc.text(lines, margin, y);
      y += lines.length * 11 + 4;
    }
  } else {
    drawKeyValue(
      "Activity records",
      "Case create/update events are stored separately in Postgres case_audit_events. Deployed Cloud policies were not verified.",
    );
  }

  // Footer on every page
  const pageCount = doc.getNumberOfPages();
  for (let p = 1; p <= pageCount; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, pageHeight - 36, pageWidth - margin, pageHeight - 36);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "Exploratory measurements only · Human judgment remains authoritative · No chain-of-custody guarantee",
      margin,
      pageHeight - 22,
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 22, { align: "right" });
  }

  const blob = doc.output("blob");
  const fileName = `MeetShield-${input.caseReference}-Case-Summary.pdf`;
  return { blob, fileName };
}
