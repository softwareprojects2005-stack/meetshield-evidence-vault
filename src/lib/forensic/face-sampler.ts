import { FaceObservationSchema, type FaceObservation } from "@/lib/forensic/face-observation";

type FaceWorkerRequest =
  | {
      kind: "init";
      requestId: string;
      wasmRoot: string;
      modelAssetPath: string;
    }
  | {
      kind: "process";
      requestId: string;
      bitmap: ImageBitmap;
      captureSequence: number;
      requestedTimestampSec: number;
      actualTimestampSec: number | null;
      frameWidth: number;
      frameHeight: number;
    }
  | { kind: "close"; requestId: string };

type FaceWorkerResponse =
  | { kind: "initialized"; requestId: string }
  | { kind: "processed"; requestId: string; faceObservation: unknown }
  | { kind: "error"; requestId: string; message: string }
  | { kind: "closed"; requestId: string };

export const FACE_WORKER_CLOSE_TIMEOUT_MS = 1500;

export function getFaceWasmRoot(isDevelopment: boolean): string {
  return isDevelopment ? "/node_modules/@mediapipe/tasks-vision/wasm" : "/mediapipe-wasm";
}

export class FaceSampler {
  private worker: Worker | null = null;
  private pending = new Map<
    string,
    {
      resolve: (value: FaceObservation | Error) => void;
      timeout: number;
    }
  >();
  private status: "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED" = "UNAVAILABLE";
  private failureReason: string | null = null;
  private abortListener: (() => void) | null = null;
  private closeRequested = false;

  constructor(private readonly signal?: AbortSignal) {}

  getStatus(): "AVAILABLE" | "UNAVAILABLE" | "FAILED" | "CANCELLED" {
    return this.status;
  }

  getFailureReason(): string | null {
    return this.failureReason;
  }

  async initialize(): Promise<void> {
    if (this.signal?.aborted) {
      this.status = "CANCELLED";
      this.failureReason = "Face sampling was cancelled.";
      throw this.abortError();
    }
    if (typeof Worker === "undefined") {
      this.status = "UNAVAILABLE";
      this.failureReason = "This browser does not provide Web Workers.";
      return;
    }
    if (typeof createImageBitmap === "undefined") {
      this.status = "UNAVAILABLE";
      this.failureReason = "This browser does not provide bounded ImageBitmap frame transfer.";
      return;
    }

    try {
      this.worker = new Worker(new URL("./workers/face-landmarks.worker.ts", import.meta.url), {
        type: "module",
        name: "meetshield-face-landmarks",
      });
      this.worker.onmessage = (event: MessageEvent<FaceWorkerResponse>) => {
        const response = event.data;
        if (response.kind === "initialized") {
          const pending = this.pending.get(response.requestId);
          if (!pending) return;
          window.clearTimeout(pending.timeout);
          this.pending.delete(response.requestId);
          pending.resolve(new Error("MediaPipe face processor initialized."));
          return;
        }
        if (response.kind === "processed") {
          const pending = this.pending.get(response.requestId);
          if (!pending) return;
          window.clearTimeout(pending.timeout);
          this.pending.delete(response.requestId);
          try {
            pending.resolve(FaceObservationSchema.parse(response.faceObservation));
          } catch (error) {
            pending.resolve(
              error instanceof Error ? error : new Error("Invalid face observation response."),
            );
          }
          return;
        }
        if (response.kind === "closed") {
          const pending = this.pending.get(response.requestId);
          if (!pending) return;
          window.clearTimeout(pending.timeout);
          this.pending.delete(response.requestId);
          pending.resolve(new Error("Face processor closed."));
          return;
        }
        if (response.kind === "error") {
          const pending = this.pending.get(response.requestId);
          if (!pending) return;
          window.clearTimeout(pending.timeout);
          this.pending.delete(response.requestId);
          pending.resolve(new Error(response.message));
        }
      };
      this.worker.onerror = (event) => {
        if (this.closeRequested || this.signal?.aborted) return;
        this.status = "FAILED";
        this.failureReason = event.message || "The face-worker could not run.";
        for (const pending of this.pending.values()) {
          window.clearTimeout(pending.timeout);
          pending.resolve(new Error(this.failureReason));
        }
        this.pending.clear();
      };

      this.abortListener = () => {
        this.status = "CANCELLED";
        this.failureReason = "Face sampling was cancelled.";
        this.close();
      };
      this.signal?.addEventListener("abort", this.abortListener, { once: true });

      await this.request(
        {
          kind: "init",
          requestId: crypto.randomUUID(),
          wasmRoot: getFaceWasmRoot(import.meta.env.DEV),
          modelAssetPath: "/models/face_landmarker.task",
        },
        30_000,
      ).then((result) => {
        if (this.signal?.aborted || this.closeRequested) {
          this.status = "CANCELLED";
          this.failureReason = "Face sampling was cancelled.";
          throw this.abortError();
        }
        if (result instanceof Error && result.message === "MediaPipe face processor initialized.") {
          this.status = "AVAILABLE";
          this.failureReason = null;
          return;
        }
        if (result instanceof Error) throw result;
      });
    } catch (error) {
      if (this.status !== "CANCELLED") {
        this.status = "FAILED";
        this.failureReason =
          error instanceof Error ? error.message : "MediaPipe face processor failed to initialize.";
      }
    }
  }

  async processFrame(params: {
    bitmap: ImageBitmap;
    captureSequence: number;
    requestedTimestampSec: number;
    actualTimestampSec: number | null;
    frameWidth: number;
    frameHeight: number;
  }): Promise<FaceObservation> {
    if (this.status !== "AVAILABLE" || !this.worker) {
      throw new Error(this.failureReason ?? "The face processor is unavailable.");
    }
    const requestId = crypto.randomUUID();
    const request: FaceWorkerRequest = {
      kind: "process",
      requestId,
      bitmap: params.bitmap,
      captureSequence: params.captureSequence,
      requestedTimestampSec: params.requestedTimestampSec,
      actualTimestampSec: params.actualTimestampSec,
      frameWidth: params.frameWidth,
      frameHeight: params.frameHeight,
    };
    const result = await this.request(request, 15_000);
    if (result instanceof Error) throw result;
    return result;
  }

  close(): void {
    if (this.closeRequested) return;
    this.closeRequested = true;
    if (this.signal && this.abortListener) {
      this.signal.removeEventListener("abort", this.abortListener);
    }
    this.abortListener = null;
    const cancellation = this.status === "CANCELLED";
    for (const pending of this.pending.values()) {
      window.clearTimeout(pending.timeout);
      pending.resolve(cancellation ? this.abortError() : new Error("Face processor closed."));
    }
    this.pending.clear();
    if (this.worker) {
      const worker = this.worker;
      const closeRequestId = crypto.randomUUID();
      try {
        worker.postMessage({
          kind: "close",
          requestId: closeRequestId,
        } satisfies FaceWorkerRequest);
        const closeTimeout = window.setTimeout(() => {
          const pending = this.pending.get(closeRequestId);
          if (!pending) return;
          this.pending.delete(closeRequestId);
          pending.resolve(new Error("Worker close acknowledgement timed out."));
        }, FACE_WORKER_CLOSE_TIMEOUT_MS);
        this.pending.set(closeRequestId, {
          timeout: closeTimeout,
          resolve: () => {
            window.clearTimeout(closeTimeout);
            this.pending.delete(closeRequestId);
            worker.terminate();
          },
        });
      } catch {
        worker.terminate();
      }
      this.worker = null;
    }
  }

  private abortError(): Error {
    const error = new Error("Media analysis was cancelled.");
    error.name = "AbortError";
    return error;
  }

  private request(request: FaceWorkerRequest, timeoutMs: number): Promise<FaceObservation | Error> {
    if (!this.worker) return Promise.resolve(new Error("Face worker is unavailable."));
    return new Promise((resolve) => {
      const timeout = window.setTimeout(() => {
        const pending = this.pending.get(request.requestId);
        if (!pending) return;
        this.pending.delete(request.requestId);
        resolve(new Error("Face processor timed out."));
      }, timeoutMs);
      this.pending.set(request.requestId, { resolve, timeout });
      if (request.kind === "process") {
        this.worker?.postMessage(request, [request.bitmap]);
      } else {
        this.worker?.postMessage(request);
      }
    });
  }
}
