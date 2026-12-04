import { describe, expect, it } from "vitest";

import { computeFusionVerdict, runBrowserForensicAnalysis } from "@/lib/forensic-engine";
import { generateForensicPdfBlob } from "@/lib/pdf-report";
import { computeExpiryIso, nextCaseStatusForDecision } from "@/lib/vault-storage";

describe("Forensic fusion, retention expiry, and PDF dossier generation", () => {
  it("computes fusion verdicts accurately across risk bands", () => {
    const low = computeFusionVerdict({
      qualityPassed: true,
      avScore: 92,
      rppgScore: 88,
      hasVideo: true,
      hasAudio: true,
    });
    expect(low.riskLevel).toBe("LOW_RISK");
    expect(low.overallConfidence).toBeGreaterThanOrEqual(78);

    const high = computeFusionVerdict({
      qualityPassed: false,
      avScore: 22,
      rppgScore: 25,
      hasVideo: true,
      hasAudio: true,
    });
    expect(high.riskLevel).toBe("HIGH_RISK");
    expect(high.overallConfidence).toBeLessThan(56);

    const inconclusive = computeFusionVerdict({
      qualityPassed: false,
      avScore: 0,
      rppgScore: 0,
      hasVideo: false,
      hasAudio: false,
    });
    expect(inconclusive.riskLevel).toBe("INCONCLUSIVE");
  });

  it("maps review decisions and retention policies to expected states", () => {
    expect(nextCaseStatusForDecision("APPROVE")).toBe("CLOSED");
    expect(nextCaseStatusForDecision("REJECT")).toBe("CLOSED");
    expect(nextCaseStatusForDecision("FLAG")).toBe("PENDING_REVIEW");
    expect(nextCaseStatusForDecision("ESCALATE")).toBe("PENDING_REVIEW");

    const base = new Date("2026-01-01T00:00:00.000Z");
    expect(computeExpiryIso("ZERO_RETENTION", base)).toBeNull();
    expect(computeExpiryIso("LEGAL_HOLD", base)).toBeNull();
    expect(computeExpiryIso("30_DAYS", base)).toBe("2026-01-31T00:00:00.000Z");
  });

  it("runs browser forensic analysis and outputs a valid branded PDF report", async () => {
    const webmBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x02]);
    const file = new File([webmBytes], "board-briefing.webm", { type: "video/webm" });

    const report = await runBrowserForensicAnalysis(file);
    expect(report.processingMode).toBe("ON_DEVICE_BROWSER");
    expect(report.sha256).toHaveLength(64);
    expect(report.timeline).toHaveLength(14);

    const { blob, fileName } = await generateForensicPdfBlob({
      caseRecord: {
        id: "11111111-1111-1111-1111-111111111111",
        owner_id: "22222222-2222-2222-2222-222222222222",
        title: "Q4 Treasury Wire Briefing",
        source_context: "Verify executive authorization call.",
        status: "PENDING_REVIEW",
        created_at: "2026-12-01T10:00:00.000Z",
        updated_at: "2026-12-02T12:00:00.000Z",
      },
      caseReference: "MS-11111111",
      vault: {
        forensicReport: report,
        retention: {
          policy: "30_DAYS",
          legalHoldReason: "",
          expiresAt: "2027-01-01T00:00:00.000Z",
          retainedMediaPath: null,
          retainedMediaName: null,
          retainedMediaBytes: 0,
          retainedMediaSha256: null,
          scanStatus: "NOT_RETAINED",
          updatedAt: "2026-12-02T12:00:00.000Z",
          autoPurgedAt: null,
        },
        decisions: [
          {
            id: "dec-1",
            decision: "FLAG",
            comment: "Manual inspection of window 4 requested.",
            reasonCode: "AV_SYNC_DESYNC_DETECTED",
            reviewerId: "22222222-2222-2222-2222-222222222222",
            reviewerName: "Alex Mercer",
            reviewerRole: "LEAD_INVESTIGATOR",
            previousStatus: "OPEN",
            nextStatus: "PENDING_REVIEW",
            reportSha256: report.sha256,
            createdAt: "2026-12-02T12:05:00.000Z",
          },
        ],
        auditTrail: [
          {
            id: "aud-1",
            action: "forensic.analyzed",
            actorId: "22222222-2222-2222-2222-222222222222",
            actorName: "Alex Mercer",
            actorRole: "LEAD_INVESTIGATOR",
            summary: "Completed browser-native scan.",
            metadata: { confidence: report.overallConfidence },
            createdAt: "2026-12-02T12:02:00.000Z",
          },
        ],
      },
      investigator: {
        name: "Alex Mercer",
        email: "alex@meetshield.test",
        role: "LEAD_INVESTIGATOR",
        badgeId: "INV-222222",
        organization: "MeetShield Security",
        language: "en",
        timezone: "UTC",
      },
    });

    expect(fileName).toBe("MeetShield-MS-11111111-Forensic-Report.pdf");
    expect(blob.type).toBe("application/pdf");
    expect(blob.size).toBeGreaterThan(1500);
    const headerBuf = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error ?? new Error("Failed to read PDF blob"));
      reader.readAsArrayBuffer(blob.slice(0, 5));
    });
    const pdfPrefix = new TextDecoder().decode(new Uint8Array(headerBuf));
    expect(pdfPrefix).toBe("%PDF-");
  });
});
