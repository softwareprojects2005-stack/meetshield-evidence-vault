import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FACE_SAMPLING_CONFIG_VERSION,
  FACE_SAMPLING_ENGINE_VERSION,
  FaceObservationSchema,
  type FaceObservation,
} from "@/lib/forensic/face-observation";
import { adaptFaceSamplingToEvidence } from "@/lib/forensic/face-evidence-adapter";
import {
  aggregateFaceObservations,
  createFaceSamplingResult,
  createUnavailableFaceObservation,
  deriveLandmarkCoverage,
} from "@/lib/forensic/face-sampling";
import { calculateFaceFrameDimensions } from "@/lib/forensic/shared-frame-sampling";
import { FaceSampler } from "@/lib/forensic/face-sampler";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function makeObservation(
  captureSequence: number,
  actualTimestampSec: number | null,
  status: FaceObservation["status"] = "FACE_AVAILABLE",
): FaceObservation {
  return FaceObservationSchema.parse({
    schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
    observationId: `face-observation-${captureSequence + 1}`,
    captureSequence,
    requestedTimestampSec: captureSequence + 0.5,
    actualTimestampSec,
    status,
    processorStatus: "AVAILABLE",
    frameWidth: 640,
    frameHeight: 360,
    detectedFaceCount:
      status === "NO_FACE"
        ? 0
        : status === "MULTIPLE_FACES"
          ? 2
          : status === "FACE_AVAILABLE"
            ? 1
            : 0,
    faces:
      status === "NO_FACE"
        ? []
        : status === "MULTIPLE_FACES"
          ? [
              {
                faceIndex: 0,
                xmin: 0.1,
                ymin: 0.1,
                xmax: 0.4,
                ymax: 0.6,
                landmarkCount: 478,
                landmarkCoverage: 1,
                geometricPlausibility: "AVAILABLE",
                faceSizeRatio: 0.15,
              },
              {
                faceIndex: 1,
                xmin: 0.5,
                ymin: 0.1,
                xmax: 0.8,
                ymax: 0.6,
                landmarkCount: 478,
                landmarkCoverage: 1,
                geometricPlausibility: "AVAILABLE",
                faceSizeRatio: 0.15,
              },
            ]
          : status === "FACE_AVAILABLE"
            ? [
                {
                  faceIndex: 0,
                  xmin: 0.2,
                  ymin: 0.1,
                  xmax: 0.8,
                  ymax: 0.9,
                  landmarkCount: 478,
                  landmarkCoverage: 1,
                  geometricPlausibility: "AVAILABLE",
                  faceSizeRatio: 0.48,
                },
              ]
            : [],
    failureReason:
      status === "FACE_AVAILABLE" || status === "NO_FACE" || status === "MULTIPLE_FACES"
        ? null
        : "Processing was unavailable.",
  });
}

describe("shared face-sampling foundation", () => {
  it("creates valid single-face, no-face and multiple-face observations", () => {
    expect(makeObservation(0, 0.5, "FACE_AVAILABLE").detectedFaceCount).toBe(1);
    expect(makeObservation(1, 1.5, "NO_FACE").detectedFaceCount).toBe(0);
    expect(makeObservation(2, 2.5, "MULTIPLE_FACES").detectedFaceCount).toBe(2);
  });

  it("calculates bounded face-frame dimensions without changing aspect ratio", () => {
    expect(calculateFaceFrameDimensions(1920, 1080)).toEqual({ width: 640, height: 360 });
    expect(calculateFaceFrameDimensions(1080, 1920)).toEqual({ width: 203, height: 360 });
    expect(calculateFaceFrameDimensions(320, 240)).toEqual({ width: 320, height: 240 });
  });

  it("rejects invalid and non-finite landmark coordinates", () => {
    const coverage = deriveLandmarkCoverage([
      { x: Number.NaN, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ]);
    expect(coverage.landmarkCount).toBe(1);
    expect(coverage.geometricPlausibility).toBe("INVALID");
  });

  it("handles duplicate and discontinuous timestamps without interpolation", () => {
    const duplicate = makeObservation(0, 1);
    const duplicateAgain = makeObservation(1, 1);
    const gap = makeObservation(2, 4);
    const quality = aggregateFaceObservations([duplicate, duplicateAgain, gap], "AVAILABLE");

    expect(quality.timestampGapCount).toBe(1);
    expect(quality.longestTimestampGapSec).toBe(3);
  });

  it("marks processor failure unavailable rather than insufficient quality", () => {
    const observations = [
      createUnavailableFaceObservation({
        captureSequence: 0,
        requestedTimestampSec: 0.5,
        frameWidth: 640,
        frameHeight: 360,
        status: "PROCESSING_UNAVAILABLE",
        failureReason: "Worker initialization failed.",
        processorStatus: "FAILED",
      }),
    ];
    const quality = aggregateFaceObservations(observations, "FAILED");

    expect(quality.status).toBe("UNAVAILABLE");
    expect(quality.successfulSampleFraction).toBeNull();
    expect(quality.missingObservationCount).toBe(1);
  });

  it("keeps cancellation unavailable and does not turn it into successful evidence", () => {
    const quality = aggregateFaceObservations([], "CANCELLED");

    expect(quality.status).toBe("UNAVAILABLE");
    expect(quality.processorStatus).toBe("CANCELLED");
    expect(quality.successfulSampleFraction).toBeNull();
  });

  it("does not interpret missing observations or multiple faces as negative evidence", () => {
    const observations = [
      makeObservation(0, 0.5, "NO_FACE"),
      makeObservation(1, 1.5, "NO_FACE"),
      makeObservation(2, 2.5, "MULTIPLE_FACES"),
    ];
    const quality = aggregateFaceObservations(observations, "AVAILABLE");

    expect(quality.status).toBe("INSUFFICIENT_QUALITY");
    expect(quality.faceVisibleSampleFraction).toBeCloseTo(1 / 3);
    expect(quality.multipleFaceSampleFraction).toBeCloseTo(1 / 3);
    expect(quality.conditions.find((condition) => condition.id === "SINGLE_FACE")?.status).toBe(
      "FAIL",
    );
  });

  it("adapts face observations into the versioned evidence contract without changing the report contract", () => {
    const result = createFaceSamplingResult(
      [
        makeObservation(0, 0.5, "FACE_AVAILABLE"),
        makeObservation(1, 1.5, "NO_FACE"),
        makeObservation(2, 2.5, "FACE_AVAILABLE"),
      ],
      "AVAILABLE",
    );
    const evidence = adaptFaceSamplingToEvidence(result);
    const record = evidence.find(
      ({ measurement }) => measurement.metric === "face_visible_sample_fraction",
    );

    expect(evidence.length).toBe(7);
    expect(record?.schemaVersion).toBe("meetshield-evidence-v1");
    expect(record?.measurement.value).not.toBe(0);
    expect(result.observations).toHaveLength(3);
  });

  it("remains fail-closed when the face worker and ImageBitmap are unavailable", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "Worker");
    if (descriptor) Reflect.deleteProperty(globalThis, "Worker");
    const sampler = new FaceSampler(new AbortController().signal);
    await sampler.initialize();

    expect(sampler.getStatus()).toBe("UNAVAILABLE");
    expect(sampler.getFailureReason()).toContain("Web Workers");
    expect(createFaceSamplingResult([], sampler.getStatus()).quality.status).toBe("UNAVAILABLE");
  });

  it("terminates and cancels an initialized worker", async () => {
    const instances: Array<{ terminate: ReturnType<typeof vi.fn> }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = vi.fn();
      constructor() {
        instances.push(this);
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "initialized", requestId: message.requestId },
              }),
            ),
          );
        }
        if (message.kind === "close") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "closed", requestId: message.requestId },
              }),
            ),
          );
        }
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const controller = new AbortController();
    const sampler = new FaceSampler(controller.signal);
    await sampler.initialize();
    expect(sampler.getStatus()).toBe("AVAILABLE");

    controller.abort();
    sampler.close();
    expect(instances).toHaveLength(1);
    await new Promise((resolve) => window.setTimeout(resolve, 150));
    expect(instances[0]?.terminate).toHaveBeenCalledOnce();
  });

  it("rejects cancellation before worker initialization and prevents successful status", async () => {
    const controller = new AbortController();
    controller.abort();
    const sampler = new FaceSampler(controller.signal);

    await expect(sampler.initialize()).rejects.toMatchObject({ name: "AbortError" });
    expect(sampler.getStatus()).toBe("CANCELLED");
  });

  it("cancels an awaiting frame request without a late observation", async () => {
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = vi.fn();
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "initialized", requestId: message.requestId },
              }),
            ),
          );
        }
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const controller = new AbortController();
    const sampler = new FaceSampler(controller.signal);
    await sampler.initialize();
    const bitmap = {
      close: vi.fn(),
    } as unknown as ImageBitmap;
    const processing = sampler.processFrame({
      bitmap,
      captureSequence: 0,
      requestedTimestampSec: 0.5,
      actualTimestampSec: 0.5,
      frameWidth: 640,
      frameHeight: 360,
    });

    controller.abort();
    sampler.close();

    await expect(processing).rejects.toMatchObject({ name: "AbortError" });
  });

  it("supports repeated start-cancel-start cycles", async () => {
    let instances = 0;
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = vi.fn();
      constructor() {
        instances++;
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "initialized", requestId: message.requestId },
              }),
            ),
          );
        }
        if (message.kind === "close") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "closed", requestId: message.requestId },
              }),
            ),
          );
        }
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const firstController = new AbortController();
    const first = new FaceSampler(firstController.signal);
    await first.initialize();
    firstController.abort();
    first.close();

    const second = new FaceSampler(new AbortController().signal);
    await second.initialize();
    second.close();

    expect(instances).toBe(2);
  });
});
