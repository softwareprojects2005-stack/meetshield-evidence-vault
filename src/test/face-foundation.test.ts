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
import {
  FACE_WORKER_CLOSE_TIMEOUT_MS,
  FaceSampler,
  getFaceWasmRoot,
} from "@/lib/forensic/face-sampler";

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
  it("uses package WASM in development and public WASM in production", () => {
    expect(getFaceWasmRoot(true)).toBe("/node_modules/@mediapipe/tasks-vision/wasm");
    expect(getFaceWasmRoot(false)).toBe("/mediapipe-wasm");
  });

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

  it("preserves the close acknowledgement when cancellation cleanup calls close twice", async () => {
    const instances: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      closeRequestId: string | null;
      terminate: ReturnType<typeof vi.fn>;
    }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      closeRequestId: string | null = null;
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
          this.closeRequestId = message.requestId;
        }
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const controller = new AbortController();
    const sampler = new FaceSampler(controller.signal);
    await sampler.initialize();
    controller.abort();
    sampler.close();

    const worker = instances[0];
    if (!worker?.closeRequestId) throw new Error("The worker close request was not sent.");
    expect(worker.terminate).not.toHaveBeenCalled();

    worker.onmessage?.(
      new MessageEvent("message", {
        data: { kind: "closed", requestId: worker.closeRequestId },
      }),
    );

    expect(worker.terminate).toHaveBeenCalledOnce();
    expect(sampler.getStatus()).toBe("CANCELLED");
  });

  it("terminates a worker after the bounded close timeout when acknowledgement never arrives", async () => {
    vi.useFakeTimers();
    try {
      const instances: Array<{
        onmessage: ((event: MessageEvent) => void) | null;
        closeRequests: string[];
        terminate: ReturnType<typeof vi.fn>;
      }> = [];
      class TestWorker {
        onmessage: ((event: MessageEvent) => void) | null = null;
        onerror: ((event: ErrorEvent) => void) | null = null;
        closeRequests: string[] = [];
        terminate = vi.fn();
        constructor() {
          instances.push(this);
        }
        postMessage(message: { kind: string; requestId: string }) {
          if (message.kind === "init") {
            this.onmessage?.(
              new MessageEvent("message", {
                data: { kind: "initialized", requestId: message.requestId },
              }),
            );
          }
          if (message.kind === "close") this.closeRequests.push(message.requestId);
        }
      }
      vi.stubGlobal("Worker", TestWorker);
      vi.stubGlobal("createImageBitmap", vi.fn());

      const controller = new AbortController();
      const sampler = new FaceSampler(controller.signal);
      await sampler.initialize();
      controller.abort();
      sampler.close();

      const worker = instances[0];
      if (!worker) throw new Error("The face worker was not created.");
      expect(worker.closeRequests).toHaveLength(1);
      expect(worker.terminate).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(FACE_WORKER_CLOSE_TIMEOUT_MS - 1);
      expect(worker.terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);

      expect(worker.terminate).toHaveBeenCalledOnce();
      expect(sampler.getStatus()).toBe("CANCELLED");
      sampler.close();
      expect(worker.terminate).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores initialization delivered after timeout termination and permits a fresh sampler", async () => {
    vi.useFakeTimers();
    try {
      const instances: Array<{
        onmessage: ((event: MessageEvent) => void) | null;
        initRequestId: string | null;
        terminate: ReturnType<typeof vi.fn>;
      }> = [];
      class TestWorker {
        onmessage: ((event: MessageEvent) => void) | null = null;
        onerror: ((event: ErrorEvent) => void) | null = null;
        initRequestId: string | null = null;
        terminate = vi.fn();
        private readonly workerId: number;
        constructor() {
          this.workerId = instances.length + 1;
          instances.push(this);
        }
        postMessage(message: { kind: string; requestId: string }) {
          if (message.kind === "init") {
            this.initRequestId = message.requestId;
            if (this.workerId === 2) {
              this.onmessage?.(
                new MessageEvent("message", {
                  data: { kind: "initialized", requestId: message.requestId },
                }),
              );
            }
          }
          if (message.kind === "close" && this.workerId === 2) {
            window.setTimeout(
              () =>
                this.onmessage?.(
                  new MessageEvent("message", {
                    data: { kind: "closed", requestId: message.requestId },
                  }),
                ),
              0,
            );
          }
        }
      }
      vi.stubGlobal("Worker", TestWorker);
      vi.stubGlobal("createImageBitmap", vi.fn());

      const controller = new AbortController();
      const cancelledSampler = new FaceSampler(controller.signal);
      const initialization = cancelledSampler.initialize();
      const cancelledWorker = instances[0];
      if (!cancelledWorker?.initRequestId) {
        throw new Error("The cancelled worker did not receive an initialization request.");
      }
      controller.abort();
      await initialization;
      await vi.advanceTimersByTimeAsync(FACE_WORKER_CLOSE_TIMEOUT_MS);

      expect(cancelledWorker.terminate).toHaveBeenCalledOnce();
      cancelledWorker.onmessage?.(
        new MessageEvent("message", {
          data: { kind: "initialized", requestId: cancelledWorker.initRequestId },
        }),
      );
      expect(cancelledSampler.getStatus()).toBe("CANCELLED");
      expect(cancelledSampler.getFailureReason()).toBe("Face sampling was cancelled.");

      const freshSampler = new FaceSampler();
      await freshSampler.initialize();
      expect(freshSampler.getStatus()).toBe("AVAILABLE");
      freshSampler.close();
      await vi.advanceTimersByTimeAsync(0);
      expect(instances[1]?.terminate).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not let an initialization response racing with abort revive the sampler", async () => {
    const instances: Array<{
      onerror: ((event: ErrorEvent) => void) | null;
      terminate: ReturnType<typeof vi.fn>;
    }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      terminate = vi.fn();
      constructor() {
        instances.push(this);
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          this.onmessage?.(
            new MessageEvent("message", {
              data: { kind: "initialized", requestId: message.requestId },
            }),
          );
        }
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const controller = new AbortController();
    const sampler = new FaceSampler(controller.signal);
    const initialization = sampler.initialize();
    controller.abort();

    await initialization;
    const worker = instances[0];
    worker?.onerror?.(new ErrorEvent("error", { message: "late worker failure" }));

    expect(sampler.getStatus()).toBe("CANCELLED");
    expect(sampler.getFailureReason()).toBe("Face sampling was cancelled.");
  });

  it("ignores an initialization response delivered after the worker was closed", async () => {
    const instances: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      onerror: ((event: ErrorEvent) => void) | null;
      initRequestId: string | null;
      closeRequestId: string | null;
      terminate: ReturnType<typeof vi.fn>;
    }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      initRequestId: string | null = null;
      closeRequestId: string | null = null;
      terminate = vi.fn();
      constructor() {
        instances.push(this);
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") this.initRequestId = message.requestId;
        if (message.kind === "close") this.closeRequestId = message.requestId;
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const controller = new AbortController();
    const sampler = new FaceSampler(controller.signal);
    const initialization = sampler.initialize();
    controller.abort();
    await initialization;

    const closedWorker = instances[0];
    if (!closedWorker?.initRequestId || !closedWorker.closeRequestId) {
      throw new Error("The worker initialization and close requests were not sent.");
    }
    closedWorker.onmessage?.(
      new MessageEvent("message", {
        data: { kind: "initialized", requestId: closedWorker.initRequestId },
      }),
    );
    closedWorker.onerror?.(new ErrorEvent("error", { message: "late worker failure" }));

    expect(sampler.getStatus()).toBe("CANCELLED");
    expect(closedWorker.terminate).not.toHaveBeenCalled();

    closedWorker.onmessage?.(
      new MessageEvent("message", {
        data: { kind: "closed", requestId: closedWorker.closeRequestId },
      }),
    );
    expect(closedWorker.terminate).toHaveBeenCalledOnce();
    expect(sampler.getStatus()).toBe("CANCELLED");
  });

  it("marks a worker error during initialization as failed and cleans it up", async () => {
    const instances: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      onerror: ((event: ErrorEvent) => void) | null;
      closeRequestId: string | null;
      terminate: ReturnType<typeof vi.fn>;
    }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      closeRequestId: string | null = null;
      terminate = vi.fn();
      constructor() {
        instances.push(this);
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          queueMicrotask(() =>
            this.onerror?.(
              new ErrorEvent("error", { message: "Worker stopped during initialization." }),
            ),
          );
        }
        if (message.kind === "close") {
          this.closeRequestId = message.requestId;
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

    const sampler = new FaceSampler(new AbortController().signal);
    await sampler.initialize();
    expect(sampler.getStatus()).toBe("FAILED");
    expect(sampler.getFailureReason()).toBe("Worker stopped during initialization.");

    sampler.close();
    await Promise.resolve();
    expect(instances[0]?.terminate).toHaveBeenCalledOnce();
  });

  it("surfaces worker initialization errors as failed and permits cleanup", async () => {
    const instances: Array<{
      onmessage: ((event: MessageEvent) => void) | null;
      closeRequestId: string | null;
      terminate: ReturnType<typeof vi.fn>;
    }> = [];
    class TestWorker {
      onmessage: ((event: MessageEvent) => void) | null = null;
      onerror: ((event: ErrorEvent) => void) | null = null;
      closeRequestId: string | null = null;
      terminate = vi.fn();
      constructor() {
        instances.push(this);
      }
      postMessage(message: { kind: string; requestId: string }) {
        if (message.kind === "init") {
          queueMicrotask(() =>
            this.onmessage?.(
              new MessageEvent("message", {
                data: {
                  kind: "error",
                  requestId: message.requestId,
                  message: "Model asset unavailable.",
                },
              }),
            ),
          );
        }
        if (message.kind === "close") this.closeRequestId = message.requestId;
      }
    }
    vi.stubGlobal("Worker", TestWorker);
    vi.stubGlobal("createImageBitmap", vi.fn());

    const sampler = new FaceSampler(new AbortController().signal);
    await sampler.initialize();

    expect(sampler.getStatus()).toBe("FAILED");
    expect(sampler.getFailureReason()).toBe("Model asset unavailable.");

    sampler.close();
    const failedWorker = instances[0];
    if (!failedWorker?.closeRequestId) throw new Error("The worker close request was not sent.");
    failedWorker.onmessage?.(
      new MessageEvent("message", {
        data: { kind: "closed", requestId: failedWorker.closeRequestId },
      }),
    );
    expect(failedWorker.terminate).toHaveBeenCalledOnce();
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
