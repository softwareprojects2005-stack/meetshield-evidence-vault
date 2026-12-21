import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CaseAnalysisResultsSummary } from "@/components/CaseAnalysisResultsSummary";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeReport(): ForensicAnalysisReport {
  return {
    reportId: "FR-TEST",
    analyzedAt: "2026-12-16T00:00:00.000Z",
    engineVersion: "MeetShield Browser Signal Sampler v4.0",
    processingMode: "ON_DEVICE_BROWSER",
    fileName: "sample.webm",
    fileSizeBytes: 128,
    mimeType: "video/webm",
    sha256: "a".repeat(64),
    scanResult: {
      status: "CLEAN",
      sha256: "a".repeat(64),
      detectedFormat: "WEBM",
      mimeType: "video/webm",
      sizeBytes: 128,
      checkedAt: "2026-12-16T00:00:00.000Z",
      scannerEngine: "meetshield-structural-inspection-v2",
    },
    mediaSpecs: {
      durationSec: 10,
      width: 640,
      height: 360,
      hasAudio: true,
      hasVideo: true,
      frameRate: null,
    },
    quality: {
      status: "LIMITED",
      rulesVersion: "meetshield-quality-gates-v1",
      findings: [],
      audio: {
        durationSec: 10,
        clippingSampleFraction: 0,
        silentWindowFraction: 0,
      },
      video: {
        brightness: "WITHIN_SCREENING_RANGE",
        averageSampledMotion: null,
        faceCoverage: null,
        frameRate: null,
      },
    },
    interpretation: {
      outcome: "INCONCLUSIVE",
      rulesVersion: "meetshield-quality-gates-v1",
      audioVideoSynchronization: { status: "UNAVAILABLE", reason: "Not measured." },
      rPPG: { status: "UNAVAILABLE", reason: "Not measured." },
      limitations: ["Exploratory only."],
    },
    sampling: {
      sampleCount: 2,
      videoTimestampBasis: "HTML media timeline",
      audioTimestampBasis: "Decoded buffer zero",
      activityCorrelationBasis: "Normalized window indices",
    },
    measurements: {
      averageLuminance: 100,
      averageFrameEdgeDifference: 10,
      sampledAudioDynamicRangeDb: null,
      activityCorrelation: null,
    },
    timeline: [
      {
        id: "sample-1",
        sampleIndex: 1,
        timestampSec: 1,
        audioTimestampSec: 1,
        label: "Exploratory media sample",
        audioEnergy: 40,
        frameChange: 12,
        detail: "No inference.",
      },
      {
        id: "sample-2",
        sampleIndex: 2,
        timestampSec: 2,
        audioTimestampSec: 2,
        label: "Exploratory media sample",
        audioEnergy: null,
        frameChange: null,
        detail: "Unavailable measurement.",
      },
    ],
  };
}

describe("CaseAnalysisResultsSummary", () => {
  it("renders a graphical summary from actual report values and marks missing evidence as unavailable", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );

    render(
      <CaseAnalysisResultsSummary
        report={makeReport()}
        evidenceBundle={null}
        faceSampling={null}
        rppgAcquisition={null}
        rppgProcessing={null}
        language="en"
      />,
    );

    expect(screen.getByRole("heading", { name: "Case analysis summary" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Normalized evidence timeline" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "rPPG engineering spectrum" })).toBeInTheDocument();
    expect(screen.getByText("Spectrum unavailable")).toBeInTheDocument();
    expect(screen.getByText("Why this remains inconclusive")).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Normalized evidence timeline table" }),
    ).toBeInTheDocument();
  });

  it("localizes unavailable summary copy", () => {
    render(
      <CaseAnalysisResultsSummary
        report={makeReport()}
        evidenceBundle={null}
        faceSampling={null}
        rppgAcquisition={null}
        rppgProcessing={null}
        language="es"
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Resumen del análisis del expediente" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Espectro no disponible")).toBeInTheDocument();
  });
});
