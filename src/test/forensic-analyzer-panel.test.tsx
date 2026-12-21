import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ForensicAnalyzerPanel } from "@/components/ForensicAnalyzerPanel";
import { runBrowserForensicAnalysis } from "@/lib/forensic-engine";

vi.mock("@/lib/forensic-engine", () => ({
  runBrowserForensicAnalysis: vi.fn(
    (
      _file: File,
      _progress: unknown,
      signal: AbortSignal,
      onFaceSampling?: (
        result: import("@/lib/forensic/face-observation").FaceSamplingResult,
      ) => void,
    ) =>
      new Promise((_, reject) => {
        void onFaceSampling;
        signal.addEventListener(
          "abort",
          () => {
            const error = new Error("Media analysis was cancelled.");
            error.name = "AbortError";
            reject(error);
          },
          { once: true },
        );
      }),
  ),
}));

describe("ForensicAnalyzerPanel local media cleanup", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("revokes the local preview URL and clears the selected file on cancellation", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn(() => "blob:local-preview");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    try {
      const onSelectedLocalFile = vi.fn();
      render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
          onSelectedLocalFile={onSelectedLocalFile}
        />,
      );

      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "sample.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });

      expect(await screen.findByLabelText("Local media preview")).toBeInTheDocument();
      expect(createObjectURL).toHaveBeenCalledWith(file);
      expect(onSelectedLocalFile).toHaveBeenLastCalledWith(file);

      fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));

      await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview"));
      expect(onSelectedLocalFile).toHaveBeenLastCalledWith(null);
      expect(screen.queryByLabelText("Local media preview")).not.toBeInTheDocument();
    } finally {
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("aborts active processing and releases the preview when the panel unmounts", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const createObjectURL = vi.fn(() => "blob:local-preview-unmount");
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, "createObjectURL", { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});

    try {
      const { unmount } = render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
        />,
      );
      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "sample.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });

      await screen.findByLabelText("Local media preview");
      const signal = vi.mocked(runBrowserForensicAnalysis).mock.calls[0]?.[2];
      unmount();

      expect(signal?.aborted).toBe(true);
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview-unmount");
    } finally {
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("displays the versioned meetshield-evidence-v1 face evidence bundle summary when sampling completes", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:local-preview-complete"),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });

    const { createFaceSamplingResult } = await import("@/lib/forensic/face-sampling");
    const { createFaceEvidenceBundle } = await import("@/lib/forensic/face-evidence-adapter");
    vi.mocked(runBrowserForensicAnalysis).mockImplementationOnce(
      async (_file, _progress, _signal, onFaceSampling, onFaceEvidenceBundle) => {
        const sampling = createFaceSamplingResult([], "UNAVAILABLE");
        onFaceSampling?.(sampling);
        onFaceEvidenceBundle?.(createFaceEvidenceBundle(sampling));
        return {
          reportId: "FR-TEST1234",
          analyzedAt: "2026-12-08T00:00:00.000Z",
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
            checkedAt: "2026-12-08T00:00:00.000Z",
            scannerEngine: "meetshield-structural-inspection-v2",
          },
          mediaSpecs: {
            durationSec: 10,
            width: 640,
            height: 360,
            hasAudio: false,
            hasVideo: true,
            frameRate: null,
          },
          quality: {
            status: "LIMITED",
            rulesVersion: "meetshield-quality-gates-v1",
            findings: [],
            audio: {
              durationSec: null,
              clippingSampleFraction: null,
              silentWindowFraction: null,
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
            audioVideoSynchronization: { status: "UNAVAILABLE", reason: "Not run." },
            rPPG: { status: "UNAVAILABLE", reason: "Not run." },
            limitations: ["Exploratory only."],
          },
          sampling: {
            sampleCount: 1,
            videoTimestampBasis: "HTMLVideoElement media timeline.",
            audioTimestampBasis: "Unavailable.",
            activityCorrelationBasis: "Unavailable.",
          },
          measurements: {
            averageLuminance: 100,
            averageFrameEdgeDifference: 10,
            sampledAudioDynamicRangeDb: null,
            activityCorrelation: null,
          },
          timeline: [],
        };
      },
    );

    try {
      render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
        />,
      );

      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "sample.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });

      expect(
        await screen.findByText(/Evidence contract \(meetshield-evidence-v1\)/i),
      ).toBeInTheDocument();
      expect(screen.getByText(/Rule trace: ABSTAINED/i)).toBeInTheDocument();
      expect(
        screen.getByText(
          /No validated physiological rPPG estimate is available; experimental optical evidence may be reported separately\./i,
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/face sampling geometry and coverage are reported separately/i),
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("releases temporary media preview while preserving completed session report and clears stale results when a replacement fails", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    const revokeObjectURL = vi.fn();
    let urlCounter = 0;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => `blob:local-preview-${++urlCounter}`),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revokeObjectURL });

    const { createFaceSamplingResult } = await import("@/lib/forensic/face-sampling");
    const { createFaceEvidenceBundle } = await import("@/lib/forensic/face-evidence-adapter");
    const onSelectedLocalFile = vi.fn();
    const onSessionAnalysisChange = vi.fn();

    vi.mocked(runBrowserForensicAnalysis).mockImplementationOnce(
      async (_file, _progress, _signal, onFaceSampling, onFaceEvidenceBundle) => {
        const sampling = createFaceSamplingResult([], "UNAVAILABLE");
        onFaceSampling?.(sampling);
        onFaceEvidenceBundle?.(createFaceEvidenceBundle(sampling));
        return {
          reportId: "FR-FIRST01",
          analyzedAt: "2026-12-08T00:00:00.000Z",
          engineVersion: "MeetShield Browser Signal Sampler v4.0",
          processingMode: "ON_DEVICE_BROWSER",
          fileName: "first.webm",
          fileSizeBytes: 128,
          mimeType: "video/webm",
          sha256: "b".repeat(64),
          scanResult: {
            status: "CLEAN",
            sha256: "b".repeat(64),
            detectedFormat: "WEBM",
            mimeType: "video/webm",
            sizeBytes: 128,
            checkedAt: "2026-12-08T00:00:00.000Z",
            scannerEngine: "meetshield-structural-inspection-v2",
          },
          mediaSpecs: {
            durationSec: 10,
            width: 640,
            height: 360,
            hasAudio: false,
            hasVideo: true,
            frameRate: null,
          },
          quality: {
            status: "LIMITED",
            rulesVersion: "meetshield-quality-gates-v1",
            findings: [],
            audio: {
              durationSec: null,
              clippingSampleFraction: null,
              silentWindowFraction: null,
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
            audioVideoSynchronization: { status: "UNAVAILABLE", reason: "Not run." },
            rPPG: { status: "UNAVAILABLE", reason: "Not run." },
            limitations: ["Exploratory only."],
          },
          sampling: {
            sampleCount: 1,
            videoTimestampBasis: "HTMLVideoElement media timeline.",
            audioTimestampBasis: "Unavailable.",
            activityCorrelationBasis: "Unavailable.",
          },
          measurements: {
            averageLuminance: 100,
            averageFrameEdgeDifference: 10,
            sampledAudioDynamicRangeDb: null,
            activityCorrelation: null,
          },
          timeline: [],
        };
      },
    );

    try {
      render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
          onSelectedLocalFile={onSelectedLocalFile}
          onSessionAnalysisChange={onSessionAnalysisChange}
        />,
      );

      const firstFile = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "first.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), {
        target: { files: [firstFile] },
      });

      expect(await screen.findByText("FR-FIRST01")).toBeInTheDocument();
      expect(screen.getByLabelText("Local media preview")).toBeInTheDocument();
      expect(onSessionAnalysisChange).toHaveBeenLastCalledWith(
        expect.objectContaining({
          report: expect.objectContaining({ reportId: "FR-FIRST01" }),
        }),
      );

      fireEvent.click(screen.getByRole("button", { name: "Release preview file" }));
      await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith("blob:local-preview-1"));
      expect(screen.queryByLabelText("Local media preview")).not.toBeInTheDocument();
      expect(screen.getByText("FR-FIRST01")).toBeInTheDocument();
      expect(screen.getByText(/Evidence contract \(meetshield-evidence-v1\)/i)).toBeInTheDocument();
      expect(onSelectedLocalFile).toHaveBeenLastCalledWith(null);

      vi.mocked(runBrowserForensicAnalysis).mockRejectedValueOnce(
        new Error("Video duration exceeds the 120-second analysis limit."),
      );
      const secondFile = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "too-long.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), {
        target: { files: [secondFile] },
      });

      const errorMessages = await screen.findAllByText(
        /Video duration exceeds the 120-second analysis limit\./i,
      );
      expect(errorMessages.length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText("FR-FIRST01")).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Evidence contract \(meetshield-evidence-v1\)/i),
      ).not.toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });

  it("ignores late callbacks emitted after a running scan is cancelled", async () => {
    const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "createObjectURL");
    const revokeObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn(() => "blob:late-callback"),
    });
    Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });

    let lateFaceCallback:
      ((result: import("@/lib/forensic/face-observation").FaceSamplingResult) => void) | undefined;
    let lateBundleCallback:
      ((bundle: import("@/lib/forensic/evidence-schema").EvidenceBundle) => void) | undefined;
    let resolveLateRun: ((value: never) => void) | undefined;

    vi.mocked(runBrowserForensicAnalysis).mockImplementationOnce(
      (_file, _progress, _signal, onFaceSampling, onFaceEvidenceBundle) =>
        new Promise((resolve) => {
          lateFaceCallback = onFaceSampling;
          lateBundleCallback = onFaceEvidenceBundle;
          resolveLateRun = resolve as (value: never) => void;
        }),
    );

    const { createFaceSamplingResult } = await import("@/lib/forensic/face-sampling");
    const { createFaceEvidenceBundle } = await import("@/lib/forensic/face-evidence-adapter");

    try {
      render(
        <ForensicAnalyzerPanel
          savedReport={null}
          legacyReportNeedsReview={false}
          role="ANALYST"
          language="en"
          timezone="UTC"
          onSaveReport={vi.fn()}
        />,
      );

      const file = new File([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], "slow.webm", {
        type: "video/webm",
      });
      fireEvent.change(screen.getByLabelText("Analyze local media"), { target: { files: [file] } });
      await screen.findByRole("button", { name: "Cancel analysis" });

      fireEvent.click(screen.getByRole("button", { name: "Cancel analysis" }));

      const staleSampling = createFaceSamplingResult([], "UNAVAILABLE");
      lateFaceCallback?.(staleSampling);
      lateBundleCallback?.(createFaceEvidenceBundle(staleSampling));
      resolveLateRun?.({} as never);

      await waitFor(() =>
        expect(screen.queryByRole("button", { name: "Cancel analysis" })).not.toBeInTheDocument(),
      );
      expect(
        screen.queryByText(/Evidence contract \(meetshield-evidence-v1\)/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("heading", { name: "Exploratory measurements only" }),
      ).not.toBeInTheDocument();
    } finally {
      if (createObjectURLDescriptor)
        Object.defineProperty(URL, "createObjectURL", createObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "createObjectURL");
      if (revokeObjectURLDescriptor)
        Object.defineProperty(URL, "revokeObjectURL", revokeObjectURLDescriptor);
      else Reflect.deleteProperty(URL, "revokeObjectURL");
    }
  });
});
