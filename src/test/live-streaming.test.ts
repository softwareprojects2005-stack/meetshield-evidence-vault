import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BoundedRingBuffer,
  LiveStreamingController,
  buildCompletedLiveReportAndBundle,
  classifyLiveAcquisitionError,
  inspectLiveCaptureCapabilities,
  type LiveStreamMetricsSnapshot,
} from "@/lib/forensic/live-streaming";
import { createPretrainedModelScreeningProvider } from "@/lib/forensic/model-screening";

function makeFakeTrack(kind: "video" | "audio", label: string) {
  const listeners = new Map<string, Set<() => void>>();
  let readyState: MediaStreamTrackState = "live";
  const track = {
    kind,
    label,
    get readyState() {
      return readyState;
    },
    stop: vi.fn(() => {
      readyState = "ended";
    }),
    getSettings: () => (kind === "video" ? { width: 640, height: 360 } : {}),
    addEventListener: vi.fn((event: string, cb: () => void) => {
      const set = listeners.get(event) ?? new Set();
      set.add(cb);
      listeners.set(event, set);
    }),
    removeEventListener: vi.fn((event: string, cb: () => void) => {
      listeners.get(event)?.delete(cb);
    }),
    trigger(event: string) {
      if (event === "ended") readyState = "ended";
      for (const cb of listeners.get(event) ?? []) {
        cb();
      }
    },
  };
  return track;
}

describe("live streaming acquisition and bounded pipeline", () => {
  const originalMediaDevices = navigator.mediaDevices;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: originalMediaDevices,
    });
    vi.restoreAllMocks();
  });

  it("enforces bounded ring buffer capacity without unbounded growth", () => {
    const buffer = new BoundedRingBuffer<number>(3);
    buffer.push(1);
    buffer.push(2);
    buffer.push(3);
    buffer.push(4);
    buffer.push(5);
    expect(buffer.toArray()).toEqual([3, 4, 5]);
    expect(buffer.length).toBe(3);
  });

  it("maps browser permission, hardware-busy, and screen-cancel errors accurately", () => {
    const camDenied = classifyLiveAcquisitionError(
      new DOMException("Denied", "NotAllowedError"),
      "CAMERA_MICROPHONE",
    );
    expect(camDenied.code).toBe("PERMISSION_DENIED");

    const screenCancel = classifyLiveAcquisitionError(
      new DOMException("Cancelled", "NotAllowedError"),
      "SCREEN_OR_TAB",
    );
    expect(screenCancel.code).toBe("SCREEN_CAPTURE_CANCELLED");

    const busy = classifyLiveAcquisitionError(
      new DOMException("In use", "NotReadableError"),
      "CAMERA_MICROPHONE",
    );
    expect(busy.code).toBe("DEVICE_IN_USE");
  });

  it("blocks camera/screen capture unless explicit local consent is confirmed", async () => {
    const getUserMedia = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia, getDisplayMedia: vi.fn(), enumerateDevices: vi.fn() },
    });

    const onError = vi.fn();
    const controller = new LiveStreamingController({
      sourceKind: "CAMERA_MICROPHONE",
      consentConfirmed: false,
      onError,
    });

    await controller.start();

    expect(getUserMedia).not.toHaveBeenCalled();
    expect(controller.getSnapshot().state).toBe("ERROR");
    expect(controller.getSnapshot().errorCode).toBe("CONSENT_REQUIRED");
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it("enumerates video and audio devices gracefully", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
        getDisplayMedia: vi.fn(),
        enumerateDevices: vi.fn(async () => [
          { deviceId: "cam-1", kind: "videoinput", label: "USB Studio Cam" },
          { deviceId: "mic-1", kind: "audioinput", label: "USB Condenser" },
        ]),
      },
    });

    const caps = await inspectLiveCaptureCapabilities();
    expect(caps.cameraMicSupported).toBe(true);
    expect(caps.displayCaptureSupported).toBe(true);
    expect(caps.videoInputs).toEqual([
      { deviceId: "cam-1", kind: "videoinput", label: "USB Studio Cam" },
    ]);
    expect(caps.audioInputs).toEqual([
      { deviceId: "mic-1", kind: "audioinput", label: "USB Condenser" },
    ]);
  });

  it("supports screen/tab capture without audio, warns cleanly, and tears down tracks on cancel", async () => {
    const displayVideoTrack = makeFakeTrack("video", "Browser Tab: Meeting");
    const fakeStream = {
      getVideoTracks: () => [displayVideoTrack],
      getAudioTracks: () => [],
      getTracks: () => [displayVideoTrack],
    } as unknown as MediaStream;

    const getDisplayMedia = vi.fn(async () => fakeStream);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(),
        getDisplayMedia,
        enumerateDevices: vi.fn(async () => []),
      },
    });

    const onCancelled = vi.fn();
    const controller = new LiveStreamingController({
      sourceKind: "SCREEN_OR_TAB",
      consentConfirmed: true,
      includeAudio: true,
      enableFaceSampling: false,
      onCancelled,
    });

    await controller.start();
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: true });
    expect(controller.getSnapshot().state).toBe("STREAMING");
    expect(controller.getSnapshot().warnings.join(" ")).toContain("No audio track was shared");

    controller.cancelAndDiscard();
    expect(displayVideoTrack.stop).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().state).toBe("CANCELLED");
    expect(onCancelled).toHaveBeenCalledTimes(1);
  });

  it("handles pause, resume, unexpected track end, and builds compatible Phase 1 + EvidenceBundle outputs", async () => {
    const videoTrack = makeFakeTrack("video", "Integrated Webcam");
    const audioTrack = makeFakeTrack("audio", "Built-in Mic");
    const fakeStream = {
      getVideoTracks: () => [videoTrack],
      getAudioTracks: () => [audioTrack],
      getTracks: () => [videoTrack, audioTrack],
    } as unknown as MediaStream;

    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => fakeStream),
        getDisplayMedia: vi.fn(),
        enumerateDevices: vi.fn(async () => []),
      },
    });

    const completedCalls: number[] = [];
    const controller = new LiveStreamingController({
      sourceKind: "CAMERA_MICROPHONE",
      consentConfirmed: true,
      enableFaceSampling: false,
      onCompleted: (result) => {
        completedCalls.push(result.evidenceBundle.evidence.length);
      },
    });

    await controller.start();
    await vi.advanceTimersByTimeAsync(600);
    controller.pause();
    expect(controller.getSnapshot().state).toBe("PAUSED");

    controller.resume();
    expect(controller.getSnapshot().state).toBe("STREAMING");
    expect(controller.getSnapshot().discontinuityCount).toBeGreaterThanOrEqual(1);

    // Trigger unexpected hardware unplug / stop-sharing track event
    videoTrack.trigger("ended");
    vi.useRealTimers();
    await vi.waitFor(() => {
      expect(controller.getSnapshot().state).toBe("COMPLETED");
      expect(completedCalls.length).toBe(1);
    });

    expect(videoTrack.stop).toHaveBeenCalled();
    expect(audioTrack.stop).toHaveBeenCalled();
    expect(completedCalls[0]).toBeGreaterThan(0);
  });

  it("builds honest INCONCLUSIVE live reports and preserves unavailability for pretrained classifiers", async () => {
    const snapshot: LiveStreamMetricsSnapshot = {
      state: "COMPLETED",
      sourceKind: "SCREEN_OR_TAB",
      sessionStartedAtIso: "2026-12-19T10:00:00.000Z",
      elapsedSec: 5,
      cameraLabel: null,
      microphoneLabel: "Tab Audio",
      displayLabel: "Browser Tab: Call",
      hasVideoTrack: true,
      hasAudioTrack: true,
      videoWidth: 1280,
      videoHeight: 720,
      sampledFrames: 10,
      droppedFramesBackpressure: 2,
      timestampGapsCount: 2,
      discontinuityCount: 0,
      lastLatencyMs: 8.5,
      averageLatencyMs: 7.4,
      throughputFps: 2,
      faceFramesAvailable: 0,
      faceNoFaceCount: 0,
      faceMultiFaceCount: 0,
      points: [0, 0.5, 1, 1.5, 2].map((timestampSec, sequence) => ({
        sequence,
        timestampSec,
        actualTimestampSec: timestampSec,
        clockOrigin: "HTML_MEDIA_TIMELINE",
        videoLuma: 0.45,
        motionDelta: 0.08,
        audioRms: sequence % 2 === 0 ? 0.05 : 0.15,
        audioPeak: 0.3,
        clippedSamples: 0,
        faceStatus: "SKIPPED",
        faceCount: null,
        faceCoverage: null,
        processingLatencyMs: 7.4,
        droppedBackpressure: false,
      })),
      modelScreening: createPretrainedModelScreeningProvider().inspectAvailability(),
      errorCode: null,
      errorMessage: null,
      warnings: [],
    };

    const { report, evidenceBundle } = await buildCompletedLiveReportAndBundle({
      metrics: snapshot,
      faceObservations: [],
      faceProcessorStatus: "UNAVAILABLE",
      faceDisabledReason: "Disabled in unit test",
    });

    expect(report.interpretation.outcome).toBe("INCONCLUSIVE");
    expect(report.fileName).toBe("live-screen-capture-session.stream");
    expect(report.sha256).toHaveLength(64);
    expect(report.quality.status).toBe("LIMITED");
    expect(report.quality.findings.some((f) => f.code === "LIVE_SCREEN_OR_TAB_SOURCE")).toBe(true);
    expect(report.quality.findings.some((f) => f.code === "LIVE_STREAM_GAPS_OBSERVED")).toBe(true);

    const visualModel = evidenceBundle.evidence.find(
      (r) => r.category === "visual_deepfake_model_screening",
    );
    const audioModel = evidenceBundle.evidence.find(
      (r) => r.category === "audio_spoof_model_screening",
    );
    const fusion = evidenceBundle.evidence.find((r) => r.branch === "EVIDENCE_FUSION");
    expect(visualModel?.status).toBe("UNAVAILABLE");
    expect(audioModel?.status).toBe("UNAVAILABLE");
    expect(fusion?.status).toBe("INCONCLUSIVE");
  });

  it("exposes explicit separate video/audio clock domain metadata when provided on snapshot", async () => {
    const baseSnapshot: LiveStreamMetricsSnapshot = {
      state: "COMPLETED",
      sourceKind: "CAMERA_MICROPHONE",
      sessionStartedAtIso: "2026-12-19T10:00:00.000Z",
      elapsedSec: 3,
      cameraLabel: "Camera",
      microphoneLabel: "Microphone",
      displayLabel: null,
      hasVideoTrack: true,
      hasAudioTrack: true,
      videoWidth: 640,
      videoHeight: 360,
      sampledFrames: 6,
      droppedFramesBackpressure: 0,
      timestampGapsCount: 0,
      discontinuityCount: 0,
      lastLatencyMs: 6,
      averageLatencyMs: 6,
      throughputFps: 2,
      faceFramesAvailable: 0,
      faceNoFaceCount: 0,
      faceMultiFaceCount: 0,
      points: [0, 0.5, 1].map((timestampSec, sequence) => ({
        sequence,
        timestampSec,
        actualTimestampSec: timestampSec,
        clockOrigin: "HTML_MEDIA_TIMELINE",
        videoLuma: 0.4,
        motionDelta: 0.05,
        audioRms: 0.08,
        audioPeak: 0.25,
        clippedSamples: 0,
        faceStatus: "SKIPPED",
        faceCount: null,
        faceCoverage: null,
        processingLatencyMs: 6,
        droppedBackpressure: false,
      })),
      modelScreening: createPretrainedModelScreeningProvider().inspectAvailability(),
      clockMetadata: {
        videoFrameCallbackSupported: false,
        audioOutputTimestampSupported: false,
        videoClockOrigin: "HTML_MEDIA_TIMELINE",
        audioClockOrigin: "AUDIO_CONTEXT_CLOCK",
        commonContainerClockAvailable: false,
        disclosure:
          "Browser video (HTML_MEDIA_TIMELINE) and Web Audio (AUDIO_CONTEXT_CLOCK) run on separate browser timelines; AV sync remains abstained.",
      },
      errorCode: null,
      errorMessage: null,
      warnings: [],
    };

    const { report, evidenceBundle } = await buildCompletedLiveReportAndBundle({
      metrics: baseSnapshot,
      faceObservations: [],
      faceProcessorStatus: "UNAVAILABLE",
      faceDisabledReason: "Disabled in clock metadata unit test",
    });

    expect(baseSnapshot.clockMetadata?.commonContainerClockAvailable).toBe(false);
    expect(report.interpretation.outcome).toBe("INCONCLUSIVE");
    expect(evidenceBundle.evidence.some((r) => r.branch === "EVIDENCE_FUSION")).toBe(true);
  });
});
