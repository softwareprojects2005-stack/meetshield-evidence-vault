import type { CaseRecord } from "@/lib/meetshield-data";
import { formatTimestamp, type SupportedLanguage } from "@/lib/preferences";
import { getRoleMeta, type UserRole } from "@/lib/rbac";
import { retentionPolicyLabel, type CaseVaultBundle } from "@/lib/vault-storage";

export type PdfReportInput = {
  caseRecord: CaseRecord;
  caseReference: string;
  vault: CaseVaultBundle;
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

export async function generateForensicPdfBlob(input: PdfReportInput): Promise<{ blob: Blob; fileName: string }> {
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
  doc.text("MEETSHIELD EVIDENCE VAULT", margin, 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(148, 226, 213);
  doc.text("FORENSIC INVESTIGATION & CHAIN-OF-CUSTODY DOSSIER", margin, 54);

  doc.setTextColor(203, 213, 225);
  doc.setFontSize(9);
  doc.text(`Case Ref: ${input.caseReference}`, pageWidth - margin, 36, { align: "right" });
  doc.text(`Generated: ${fmtTime(new Date().toISOString())}`, pageWidth - margin, 52, { align: "right" });
  doc.text(`Classification: PRIVATE / CASE-OWNER SCOPED`, pageWidth - margin, 68, { align: "right" });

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
  drawKeyValue("Incident Summary", input.caseRecord.source_context || "No incident summary provided.");
  drawKeyValue(
    "Investigator",
    `${input.investigator.name} (${getRoleMeta(input.investigator.role).label} · Badge ${input.investigator.badgeId})`,
  );
  drawKeyValue("Investigator Email", input.investigator.email);
  if (input.investigator.organization) {
    drawKeyValue("Organization", input.investigator.organization);
  }
  drawKeyValue("Reporting Timezone", input.investigator.timezone);
  y += 8;

  // 2. Forensic Analysis Summary
  drawSectionTitle("2. Browser-Native Forensic Summary");
  const report = input.vault.forensicReport;
  if (report) {
    drawKeyValue("Report ID", report.reportId);
    drawKeyValue("Media File", `${report.fileName} (${(report.fileSizeBytes / 1024).toFixed(1)} KB · ${report.mimeType})`);
    drawKeyValue("Media SHA-256", report.sha256);
    drawKeyValue("Authenticity Score", `${report.overallConfidence}% (${report.riskLevel})`);
    drawKeyValue("Verdict Summary", report.verdictSummary);
    drawKeyValue(
      "Quality Gate",
      `${report.qualityGate.passed ? "PASS" : "WARN"} · Luminance ${report.qualityGate.luminanceScore}/100 · Sharpness ${report.qualityGate.sharpnessScore}/100 · Audio SNR ${report.qualityGate.audioSnrDb} dB`,
    );
    drawKeyValue(
      "AV-Sync Analysis",
      `${report.avSync.status} · Offset ${report.avSync.estimatedLagMs} ms · Correlation ${report.avSync.correlation} · Score ${report.avSync.score}%`,
    );
    drawKeyValue(
      "rPPG Pulse Coherence",
      `${report.rppg.status} · Coherence ${report.rppg.coherenceScore}% · Est. ${report.rppg.pulseBpm} BPM · SNR ${report.rppg.snrDb} dB`,
    );
    drawKeyValue("Engine", `${report.engineVersion} (${report.processingMode})`);
  } else {
    drawKeyValue("Forensic Scan", "No browser-native forensic scan has been saved for this case yet.");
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
    doc.text("TIME", margin + 6, y + 2);
    doc.text("SEVERITY", margin + 56, y + 2);
    doc.text("CONF.", margin + 118, y + 2);
    doc.text("AV LAG", margin + 162, y + 2);
    doc.text("OBSERVATION", margin + 216, y + 2);
    y += 16;

    doc.setFont("helvetica", "normal");
    for (const evt of report.timeline.slice(0, 14)) {
      ensureSpace(18);
      doc.setTextColor(15, 23, 42);
      doc.text(`${evt.timestampSec}s`, margin + 6, y);
      doc.text(evt.severity, margin + 56, y);
      doc.text(`${evt.confidence}%`, margin + 118, y);
      doc.text(`${evt.avLagMs}ms`, margin + 162, y);
      const obsLines = doc.splitTextToSize(`${evt.label}: ${evt.detail}`, contentWidth - 220);
      doc.text(obsLines, margin + 216, y);
      y += Math.max(14, obsLines.length * 11) + 2;
    }
    y += 8;
  }

  // 4. Media Retention & Custody Controls
  drawSectionTitle("4. Media Retention & Custody Posture");
  const ret = input.vault.retention;
  drawKeyValue("Retention Policy", retentionPolicyLabel(ret.policy));
  drawKeyValue("Auto-Expiry", ret.expiresAt ? fmtTime(ret.expiresAt) : "Not scheduled (Zero-Retention or Legal Hold)");
  if (ret.legalHoldReason) {
    drawKeyValue("Legal Hold Reason", ret.legalHoldReason);
  }
  drawKeyValue(
    "Vault Media Artifact",
    ret.retainedMediaName
      ? `${ret.retainedMediaName} (${(ret.retainedMediaBytes / 1024).toFixed(1)} KB · Scan: ${ret.scanStatus})`
      : "None retained in cloud storage (zero-egress local analysis only)",
  );
  if (ret.retainedMediaSha256) {
    drawKeyValue("Retained SHA-256", ret.retainedMediaSha256);
  }
  y += 8;

  // 5. Review Decisions
  drawSectionTitle("5. Human Review Decisions & Dispositions");
  if (input.vault.decisions.length > 0) {
    for (const dec of input.vault.decisions.slice(0, 8)) {
      ensureSpace(44);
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
        `Reviewer: ${dec.reviewerName} (${getRoleMeta(dec.reviewerRole).label}) · ${fmtTime(dec.createdAt)}`,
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
    drawKeyValue("Review Decisions", "No formal review disposition recorded yet.");
  }
  y += 8;

  // 6. Audit Log Trail
  drawSectionTitle("6. Append-Only Vault Audit Log (Recent)");
  if (input.vault.auditTrail.length > 0) {
    for (const entry of input.vault.auditTrail.slice(0, 12)) {
      ensureSpace(26);
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(`${fmtTime(entry.createdAt)} · ${entry.action} · ${entry.actorName}`, margin, y);
      y += 11;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(15, 23, 42);
      const lines = doc.splitTextToSize(entry.summary, contentWidth);
      doc.text(lines, margin, y);
      y += lines.length * 11 + 4;
    }
  } else {
    drawKeyValue("Vault Audit Log", "Case creation and status changes are tracked in Postgres case_audit_events.");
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
      "MeetShield Zero-Egress Forensics · Human judgment remains authoritative · Tamper-evident audit record",
      margin,
      pageHeight - 22,
    );
    doc.text(`Page ${p} of ${pageCount}`, pageWidth - margin, pageHeight - 22, { align: "right" });
  }

  const blob = doc.output("blob");
  const fileName = `MeetShield-${input.caseReference}-Forensic-Report.pdf`;
  return { blob, fileName };
}
