import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceRecordSchema,
  type EvidenceRecord,
} from "@/lib/forensic/evidence-schema";
import { throwIfAborted } from "@/lib/forensic/shared-frame-sampling";

export const PRETRAINED_SCREENING_SCHEMA_VERSION = "meetshield-model-screening-v2" as const;
export const PRETRAINED_SCREENING_ENGINE_VERSION = "2.0.0" as const;
export const VISUAL_VIT_INPUT_SIZE = 384;
export const VISUAL_VIT_RESIZE_EDGE = 440;
export const AUDIO_AASIST_WINDOW_SAMPLES = 64_600;
export const AUDIO_AASIST_SAMPLE_RATE_HZ = 16_000;

const CLIP_IMAGE_MEAN = [0.48145466, 0.4578275, 0.40821073] as const;
const CLIP_IMAGE_STD = [0.26862954, 0.26130258, 0.27577711] as const;
const SCREENING_WORKER_CLOSE_TIMEOUT_MS = 1_500;
const SCREENING_INFERENCE_TIMEOUT_MS = 45_000;

export type ScreeningModality = "VISUAL_DEEPFAKE_SCREENING" | "AUDIO_SPOOF_SCREENING";

export interface PretrainedModelCandidate {
  modality: ScreeningModality;
  modelId: string;
  candidateFamily: string;
  runtimeRequirement: "onnxruntime-web" | "web-audio-wasm";
  preprocessingVersion: string;
  assetPath: string | null;
  sha256: string | null;
  licenseStatus: "UNVERIFIED" | "VERIFIED_REDISTRIBUTABLE";
  evaluationStatus: "NOT_EVALUATED" | "EXPERIMENTAL" | "INDEPENDENTLY_EVALUATED";
  assetStatus: "UNAVAILABLE_NOT_DEPLOYED" | "AVAILABLE";
  blockingReason: string;
}

export interface ModelScreeningBranchState {
  modality: ScreeningModality;
  status: "AVAILABLE" | "UNAVAILABLE";
  score: number | null;
  rawLogit: number | null;
  secondaryLogit?: number | null | undefined;
  inferenceMs?: number | null | undefined;
  label: string | null;
  candidate: PretrainedModelCandidate;
  failureReason: string | null;
}

export interface ModelScreeningSnapshot {
  schemaVersion: typeof PRETRAINED_SCREENING_SCHEMA_VERSION;
  evaluatedAtIso: string;
  visual: ModelScreeningBranchState;
  audio: ModelScreeningBranchState;
  summary: string;
}

export interface VerifiedLocalModelManifest {
  visualModel?: {
    modelId: string;
    candidateFamily: string;
    assetPath: string;
    sha256: string;
    licenseId: string;
    evaluationReference: string;
  };
  audioModel?: {
    modelId: string;
    candidateFamily: string;
    assetPath: string;
    sha256: string;
    licenseId: string;
    evaluationReference: string;
  };
}

export const MODEL_SCREENING_CANDIDATES: Readonly<
  Record<ScreeningModality, PretrainedModelCandidate>
> = {
  VISUAL_DEEPFAKE_SCREENING: {
    modality: "VISUAL_DEEPFAKE_SCREENING",
    modelId: "community-forensics-vit-int8",
    candidateFamily:
      "CommunityForensics ViT-Small patch16-384 INT8 ONNX (JeongsooP/Community-Forensics, MIT)",
    runtimeRequirement: "onnxruntime-web",
    preprocessingVersion: "commfor-clip-resize440-crop384-nchw-v1",
    assetPath: "/models/community-forensics-vit-int8.onnx",
    sha256: "968f113f1107d58bfc73444b6e87020e2d541780ad43b7a1ac3e3b18b86c2bbd",
    licenseStatus: "VERIFIED_REDISTRIBUTABLE",
    evaluationStatus: "EXPERIMENTAL",
    assetStatus: "AVAILABLE",
    blockingReason:
      "Bundled MIT checkpoint is ready for browser-local inference; score is an uncalibrated experimental screening signal until domain-specific conferencing thresholds are established.",
  },
  AUDIO_SPOOF_SCREENING: {
    modality: "AUDIO_SPOOF_SCREENING",
    modelId: "aasist-asvspoof2019-la",
    candidateFamily: "AASIST SincConv + RawNet2 + Heterogeneous GAT ONNX (clovaai/aasist, MIT)",
    runtimeRequirement: "onnxruntime-web",
    preprocessingVersion: "aasist-16khz-padfixed-64600-v1",
    assetPath: "/models/aasist.onnx",
    sha256: "130e536266b7c537f9a13029e1612a9f392fd1cc827783683b6d1c062a3db5e1",
    licenseStatus: "VERIFIED_REDISTRIBUTABLE",
    evaluationStatus: "EXPERIMENTAL",
    assetStatus: "AVAILABLE",
    blockingReason:
      "Bundled MIT checkpoint is ready for browser-local inference; ASVspoof2019 LA training exhibits out-of-domain EER shifts on compressed real-world speech and does not verify speaker identity.",
  },
};

export function createUnavailableModelCandidate(
  modality: ScreeningModality,
  reason: string,
): PretrainedModelCandidate {
  return {
    ...MODEL_SCREENING_CANDIDATES[modality],
    assetStatus: "UNAVAILABLE_NOT_DEPLOYED",
    licenseStatus: "UNVERIFIED",
    evaluationStatus: "NOT_EVALUATED",
    assetPath: null,
    sha256: null,
    blockingReason: reason,
  };
}

/**
 * Deterministic AASIST fixed-window preparation matching clovaai/aasist data_utils.pad():
 * truncates to the first 64,600 samples (~4.0375s @ 16kHz) or tile-repeats shorter windows.
 */
export function preprocessAudioSamplesForAasist(samples: Float32Array): Float32Array {
  const out = new Float32Array(AUDIO_AASIST_WINDOW_SAMPLES);
  if (samples.length === 0) return out;
  if (samples.length >= AUDIO_AASIST_WINDOW_SAMPLES) {
    for (let i = 0; i < AUDIO_AASIST_WINDOW_SAMPLES; i++) {
      const value = samples[i] ?? 0;
      out[i] = Number.isFinite(value) ? value : 0;
    }
    return out;
  }
  let offset = 0;
  while (offset < AUDIO_AASIST_WINDOW_SAMPLES) {
    const remaining = AUDIO_AASIST_WINDOW_SAMPLES - offset;
    const copyLen = Math.min(samples.length, remaining);
    for (let i = 0; i < copyLen; i++) {
      const value = samples[i] ?? 0;
      out[offset + i] = Number.isFinite(value) ? value : 0;
    }
    offset += copyLen;
  }
  return out;
}

/**
 * Linearly downmixes multi-channel PCM and resamples to 16 kHz mono for AASIST windows.
 */
export function downsampleMonoTo16k(
  channels: readonly Float32Array[],
  sourceSampleRateHz: number,
  maxOutputSamples = AUDIO_AASIST_WINDOW_SAMPLES,
): Float32Array {
  if (channels.length === 0 || !Number.isFinite(sourceSampleRateHz) || sourceSampleRateHz <= 0) {
    return new Float32Array(0);
  }
  const sourceLen = channels[0]?.length ?? 0;
  if (sourceLen === 0) return new Float32Array(0);
  const ratio = sourceSampleRateHz / AUDIO_AASIST_SAMPLE_RATE_HZ;
  const targetLen = Math.min(maxOutputSamples, Math.max(1, Math.floor(sourceLen / ratio)));
  const out = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const srcIdx = Math.min(sourceLen - 1, Math.floor(i * ratio));
    let sum = 0;
    for (let ch = 0; ch < channels.length; ch++) {
      const val = channels[ch]?.[srcIdx] ?? 0;
      sum += Number.isFinite(val) ? val : 0;
    }
    out[i] = sum / channels.length;
  }
  return out;
}

/**
 * Converts a 384x384 RGBA pixel buffer into CLIP-normalized NCHW Float32Array [1, 3, 384, 384].
 */
export function preprocessRgba384ToNchw(rgba: Uint8ClampedArray): Float32Array {
  const hw = VISUAL_VIT_INPUT_SIZE * VISUAL_VIT_INPUT_SIZE;
  if (rgba.length < hw * 4) {
    throw new Error(`Expected at least ${hw * 4} RGBA bytes for 384x384 visual screening.`);
  }
  const out = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const r = (rgba[i * 4] ?? 0) / 255.0;
    const g = (rgba[i * 4 + 1] ?? 0) / 255.0;
    const b = (rgba[i * 4 + 2] ?? 0) / 255.0;
    out[i] = (r - CLIP_IMAGE_MEAN[0]) / CLIP_IMAGE_STD[0];
    out[hw + i] = (g - CLIP_IMAGE_MEAN[1]) / CLIP_IMAGE_STD[1];
    out[2 * hw + i] = (b - CLIP_IMAGE_MEAN[2]) / CLIP_IMAGE_STD[2];
  }
  return out;
}

/**
 * Renders any drawable image/video source using shortest-edge=440 scale + center crop 384x384
 * matching CommunityForensics CLIPImageProcessor preprocessing.
 */
export function extractViT384TensorFromSource(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): Float32Array {
  if (typeof document === "undefined") {
    throw new Error("DOM Canvas is unavailable for visual ONNX preprocessing.");
  }
  const w = Math.max(1, sourceWidth);
  const h = Math.max(1, sourceHeight);
  const scale = VISUAL_VIT_RESIZE_EDGE / Math.min(w, h);
  const resizedW = Math.max(VISUAL_VIT_INPUT_SIZE, Math.round(w * scale));
  const resizedH = Math.max(VISUAL_VIT_INPUT_SIZE, Math.round(h * scale));
  const cropX = Math.max(0, Math.floor((resizedW - VISUAL_VIT_INPUT_SIZE) / 2));
  const cropY = Math.max(0, Math.floor((resizedH - VISUAL_VIT_INPUT_SIZE) / 2));

  const resizeCanvas = document.createElement("canvas");
  resizeCanvas.width = resizedW;
  resizeCanvas.height = resizedH;
  const rCtx = resizeCanvas.getContext("2d");
  if (!rCtx) throw new Error("Unable to acquire 2D canvas context for visual resize.");
  rCtx.imageSmoothingEnabled = true;
  rCtx.imageSmoothingQuality = "high";
  rCtx.drawImage(source, 0, 0, resizedW, resizedH);

  const cropCanvas = document.createElement("canvas");
  cropCanvas.width = VISUAL_VIT_INPUT_SIZE;
  cropCanvas.height = VISUAL_VIT_INPUT_SIZE;
  const cCtx = cropCanvas.getContext("2d", { willReadFrequently: true });
  if (!cCtx) throw new Error("Unable to acquire 2D canvas context for visual center crop.");
  cCtx.drawImage(
    resizeCanvas,
    cropX,
    cropY,
    VISUAL_VIT_INPUT_SIZE,
    VISUAL_VIT_INPUT_SIZE,
    0,
    0,
    VISUAL_VIT_INPUT_SIZE,
    VISUAL_VIT_INPUT_SIZE,
  );
  const imageData = cCtx.getImageData(0, 0, VISUAL_VIT_INPUT_SIZE, VISUAL_VIT_INPUT_SIZE);
  return preprocessRgba384ToNchw(imageData.data);
}

export interface PretrainedModelScreeningProvider {
  inspectAvailability(manifest?: VerifiedLocalModelManifest | null): ModelScreeningSnapshot;
}

export function createPretrainedModelScreeningProvider(): PretrainedModelScreeningProvider {
  return {
    inspectAvailability(manifest?: VerifiedLocalModelManifest | null): ModelScreeningSnapshot {
      const visualCandidate: PretrainedModelCandidate = manifest?.visualModel
        ? {
            ...MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING,
            modelId: manifest.visualModel.modelId,
            candidateFamily: manifest.visualModel.candidateFamily,
            assetPath: manifest.visualModel.assetPath,
            sha256: manifest.visualModel.sha256,
            evaluationStatus: "INDEPENDENTLY_EVALUATED",
          }
        : MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING;

      const audioCandidate: PretrainedModelCandidate = manifest?.audioModel
        ? {
            ...MODEL_SCREENING_CANDIDATES.AUDIO_SPOOF_SCREENING,
            modelId: manifest.audioModel.modelId,
            candidateFamily: manifest.audioModel.candidateFamily,
            assetPath: manifest.audioModel.assetPath,
            sha256: manifest.audioModel.sha256,
            evaluationStatus: "INDEPENDENTLY_EVALUATED",
          }
        : MODEL_SCREENING_CANDIDATES.AUDIO_SPOOF_SCREENING;

      const visualState: ModelScreeningBranchState = {
        modality: "VISUAL_DEEPFAKE_SCREENING",
        status: "UNAVAILABLE",
        score: null,
        rawLogit: null,
        label: null,
        candidate: visualCandidate,
        failureReason:
          "Verified MIT visual checkpoint is bundled locally; screening has not yet executed on a sampled media frame.",
      };

      const audioState: ModelScreeningBranchState = {
        modality: "AUDIO_SPOOF_SCREENING",
        status: "UNAVAILABLE",
        score: null,
        rawLogit: null,
        label: null,
        candidate: audioCandidate,
        failureReason:
          "Verified MIT audio checkpoint is bundled locally; screening has not yet executed on a 16 kHz audio window.",
      };

      return {
        schemaVersion: PRETRAINED_SCREENING_SCHEMA_VERSION,
        evaluatedAtIso: new Date().toISOString(),
        visual: visualState,
        audio: audioState,
        summary:
          "Local MIT ONNX checkpoints (CommunityForensics ViT INT8 & AASIST) are bundled and ready; awaiting media frames/audio to emit experimental screening scores.",
      };
    },
  };
}

type WorkerPending = {
  resolve: (value: unknown) => void;
  timeout: number;
};

/**
 * Browser-local Web Worker runner for CommunityForensics ViT INT8 visual screening
 * and AASIST audio spoof screening via onnxruntime-web WASM.
 */
export class BrowserModelScreeningRunner {
  private worker: Worker | null = null;
  private closeRequested = false;
  private visualInitialized = false;
  private audioInitialized = false;
  private readonly pending = new Map<string, WorkerPending>();
  private snapshot: ModelScreeningSnapshot =
    createPretrainedModelScreeningProvider().inspectAvailability();

  getSnapshot(): ModelScreeningSnapshot {
    return this.snapshot;
  }

  private ensureWorker(): Worker {
    if (typeof Worker === "undefined") {
      throw new Error("Web Workers are unavailable in this runtime environment.");
    }
    if (!this.worker && !this.closeRequested) {
      const worker = new Worker(new URL("./workers/screening.worker.ts", import.meta.url), {
        type: "module",
        name: "meetshield-onnx-screening",
      });
      worker.onmessage = (
        event: MessageEvent<{ requestId?: string; kind?: string } & Record<string, unknown>>,
      ) => {
        const msg = event.data;
        if (!msg?.requestId) return;
        const entry = this.pending.get(msg.requestId);
        if (!entry) return;
        window.clearTimeout(entry.timeout);
        this.pending.delete(msg.requestId);
        if (msg.kind === "error") {
          entry.resolve(new Error(String(msg["message"] ?? "ONNX worker error.")));
          return;
        }
        entry.resolve(msg);
      };
      worker.onerror = (event) => {
        const err = new Error(event.message || "ONNX screening worker failed.");
        for (const [id, entry] of this.pending.entries()) {
          window.clearTimeout(entry.timeout);
          this.pending.delete(id);
          entry.resolve(err);
        }
      };
      this.worker = worker;
    }
    if (!this.worker) {
      throw new Error("ONNX screening worker was already closed.");
    }
    return this.worker;
  }

  private sendRequest<T>(
    payload: Record<string, unknown>,
    transfer: Transferable[] = [],
    signal?: AbortSignal,
  ): Promise<T> {
    throwIfAborted(signal);
    const worker = this.ensureWorker();
    const requestId = crypto.randomUUID();
    return new Promise<T>((resolve, reject) => {
      const onAbort = () => {
        const entry = this.pending.get(requestId);
        if (entry) {
          window.clearTimeout(entry.timeout);
          this.pending.delete(requestId);
        }
        const err = new Error("Model screening was cancelled.");
        err.name = "AbortError";
        reject(err);
      };
      if (signal) {
        signal.addEventListener("abort", onAbort, { once: true });
      }
      const timeout = window.setTimeout(() => {
        if (signal) signal.removeEventListener("abort", onAbort);
        this.pending.delete(requestId);
        reject(new Error("ONNX screening worker request timed out."));
      }, SCREENING_INFERENCE_TIMEOUT_MS);

      this.pending.set(requestId, {
        timeout,
        resolve: (value) => {
          if (signal) signal.removeEventListener("abort", onAbort);
          if (value instanceof Error) {
            reject(value);
          } else {
            resolve(value as T);
          }
        },
      });
      worker.postMessage({ ...payload, requestId }, transfer);
    });
  }

  async scoreVisualSource(
    source: CanvasImageSource,
    width: number,
    height: number,
    signal?: AbortSignal,
  ): Promise<ModelScreeningBranchState> {
    try {
      throwIfAborted(signal);
      const tensor = extractViT384TensorFromSource(source, width, height);
      return await this.scoreVisualTensor(tensor, signal);
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      const reason =
        error instanceof Error ? error.message : "Visual ONNX preprocessing could not execute.";
      const branch: ModelScreeningBranchState = {
        modality: "VISUAL_DEEPFAKE_SCREENING",
        status: "UNAVAILABLE",
        score: null,
        rawLogit: null,
        label: null,
        candidate: MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING,
        failureReason: reason,
      };
      this.snapshot = {
        ...this.snapshot,
        evaluatedAtIso: new Date().toISOString(),
        visual: branch,
      };
      return branch;
    }
  }

  async scoreVisualTensor(
    tensorData: Float32Array,
    signal?: AbortSignal,
  ): Promise<ModelScreeningBranchState> {
    try {
      throwIfAborted(signal);
      if (!this.visualInitialized) {
        await this.sendRequest(
          {
            kind: "initVisual",
            wasmRoot: "/ort-wasm/",
            modelAssetPath:
              MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING.assetPath ??
              "/models/community-forensics-vit-int8.onnx",
          },
          [],
          signal,
        );
        this.visualInitialized = true;
      }
      const copy = new Float32Array(tensorData);
      const result = await this.sendRequest<{
        rawLogit: number;
        sigmoidScore: number;
        inferenceMs: number;
      }>(
        {
          kind: "scoreVisual",
          tensorData: copy,
          width: VISUAL_VIT_INPUT_SIZE,
          height: VISUAL_VIT_INPUT_SIZE,
        },
        [copy.buffer],
        signal,
      );
      const branch: ModelScreeningBranchState = {
        modality: "VISUAL_DEEPFAKE_SCREENING",
        status: "AVAILABLE",
        score: result.sigmoidScore,
        rawLogit: result.rawLogit,
        inferenceMs: result.inferenceMs,
        label: result.sigmoidScore >= 0.5 ? "ELEVATED_SYNTHETIC_SIGNAL" : "LOW_SYNTHETIC_SIGNAL",
        candidate: MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING,
        failureReason: null,
      };
      this.snapshot = {
        ...this.snapshot,
        evaluatedAtIso: new Date().toISOString(),
        visual: branch,
        summary: "Browser-local ONNX screening evaluated.",
      };
      return branch;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      const reason =
        error instanceof Error ? error.message : "Visual ONNX screening could not execute.";
      const branch: ModelScreeningBranchState = {
        modality: "VISUAL_DEEPFAKE_SCREENING",
        status: "UNAVAILABLE",
        score: null,
        rawLogit: null,
        label: null,
        candidate: MODEL_SCREENING_CANDIDATES.VISUAL_DEEPFAKE_SCREENING,
        failureReason: reason,
      };
      this.snapshot = {
        ...this.snapshot,
        evaluatedAtIso: new Date().toISOString(),
        visual: branch,
      };
      return branch;
    }
  }

  async scoreAudio16kSamples(
    mono16kSamples: Float32Array,
    signal?: AbortSignal,
  ): Promise<ModelScreeningBranchState> {
    try {
      throwIfAborted(signal);
      if (mono16kSamples.length === 0) {
        throw new Error("No 16 kHz audio samples were available for AASIST spoof screening.");
      }
      if (!this.audioInitialized) {
        await this.sendRequest(
          {
            kind: "initAudio",
            wasmRoot: "/ort-wasm/",
            modelAssetPath:
              MODEL_SCREENING_CANDIDATES.AUDIO_SPOOF_SCREENING.assetPath ?? "/models/aasist.onnx",
          },
          [],
          signal,
        );
        this.audioInitialized = true;
      }
      const padded = preprocessAudioSamplesForAasist(mono16kSamples);
      const result = await this.sendRequest<{
        spoofLogit: number;
        bonafideLogit: number;
        spoofScore: number;
        inferenceMs: number;
      }>(
        {
          kind: "scoreAudio",
          samples: padded,
        },
        [padded.buffer],
        signal,
      );
      const branch: ModelScreeningBranchState = {
        modality: "AUDIO_SPOOF_SCREENING",
        status: "AVAILABLE",
        score: result.spoofScore,
        rawLogit: result.spoofLogit,
        secondaryLogit: result.bonafideLogit,
        inferenceMs: result.inferenceMs,
        label: result.spoofScore >= 0.5 ? "ELEVATED_SPOOF_SIGNAL" : "LOW_SPOOF_SIGNAL",
        candidate: MODEL_SCREENING_CANDIDATES.AUDIO_SPOOF_SCREENING,
        failureReason: null,
      };
      this.snapshot = {
        ...this.snapshot,
        evaluatedAtIso: new Date().toISOString(),
        audio: branch,
        summary: "Browser-local ONNX screening evaluated.",
      };
      return branch;
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") throw error;
      const reason =
        error instanceof Error ? error.message : "Audio ONNX spoof screening could not execute.";
      const branch: ModelScreeningBranchState = {
        modality: "AUDIO_SPOOF_SCREENING",
        status: "UNAVAILABLE",
        score: null,
        rawLogit: null,
        label: null,
        candidate: MODEL_SCREENING_CANDIDATES.AUDIO_SPOOF_SCREENING,
        failureReason: reason,
      };
      this.snapshot = {
        ...this.snapshot,
        evaluatedAtIso: new Date().toISOString(),
        audio: branch,
      };
      return branch;
    }
  }

  close(): void {
    if (this.closeRequested) return;
    this.closeRequested = true;
    for (const [id, entry] of this.pending.entries()) {
      window.clearTimeout(entry.timeout);
      this.pending.delete(id);
      entry.resolve(new Error("Screening worker closed."));
    }
    const worker = this.worker;
    this.worker = null;
    this.visualInitialized = false;
    this.audioInitialized = false;
    if (!worker) return;
    const closeId = crypto.randomUUID();
    try {
      worker.postMessage({ kind: "close", requestId: closeId });
      const closeTimer = window.setTimeout(() => {
        this.pending.delete(closeId);
        worker.terminate();
      }, SCREENING_WORKER_CLOSE_TIMEOUT_MS);
      this.pending.set(closeId, {
        timeout: closeTimer,
        resolve: () => {
          window.clearTimeout(closeTimer);
          this.pending.delete(closeId);
          worker.terminate();
        },
      });
    } catch {
      worker.terminate();
    }
  }
}

export function buildModelScreeningEvidenceRecords(
  snapshot: ModelScreeningSnapshot,
  durationSec: number | null,
): EvidenceRecord[] {
  const validEnd =
    durationSec !== null && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;

  const visualAvailable =
    snapshot.visual.status === "AVAILABLE" &&
    snapshot.visual.score !== null &&
    Number.isFinite(snapshot.visual.score);

  const visualRecord = EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "visual-pretrained-deepfake-screening",
    branch: "TEMPORAL_CONSISTENCY",
    category: "visual_deepfake_model_screening",
    status: visualAvailable ? "AVAILABLE" : "UNAVAILABLE",
    measurement: {
      metric: "pretrained_visual_screening_score",
      value: visualAvailable ? snapshot.visual.score : null,
      unit: "ratio",
    },
    sourceInterval: {
      timeBase: {
        stream: "VIDEO",
        clockId: "pretrained-visual-screening-clock",
        origin: "UNSPECIFIED",
        description: visualAvailable
          ? "Single/bounded representative frame scored locally by CommunityForensics ViT INT8 ONNX."
          : "Pretrained visual model did not produce a score; timing aligns only to session bounds.",
      },
      startSec: 0,
      endSec: validEnd,
    },
    quality: visualAvailable
      ? {
          status: "PASS",
          conditions: [
            {
              id: "PRETRAINED_VISUAL_CHECKPOINT_AVAILABILITY",
              status: "PASS",
              description:
                "MIT-licensed CommunityForensics ViT INT8 ONNX executed locally in WASM.",
              observed: `${snapshot.visual.inferenceMs ?? 0} ms; raw logit ${(snapshot.visual.rawLogit ?? 0).toFixed(3)}`,
            },
          ],
          summary: `Browser-local visual ONNX screening emitted uncalibrated sigmoid score ${(snapshot.visual.score ?? 0).toFixed(4)} (${snapshot.visual.label ?? "EVALUATED"}).`,
        }
      : {
          status: "UNASSESSED",
          conditions: [
            {
              id: "PRETRAINED_VISUAL_CHECKPOINT_AVAILABILITY",
              status: "NOT_EVALUATED",
              description:
                "Requires local Web Worker / ONNX WASM inference on a decoded video frame.",
              observed: null,
            },
          ],
          summary: snapshot.visual.failureReason ?? snapshot.visual.candidate.blockingReason,
        },
    uncertainty: {
      kind: visualAvailable ? "QUALITATIVE" : "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: visualAvailable
        ? "Raw sigmoid transform of a ViT logit is not a calibrated probability and degrades under unseen video compression."
        : "Pretrained visual screening score and calibration uncertainty are unavailable.",
    },
    method: {
      id: snapshot.visual.candidate.modelId,
      version: PRETRAINED_SCREENING_SCHEMA_VERSION,
      evaluationStatus: visualAvailable
        ? "EXPERIMENTAL"
        : snapshot.visual.candidate.evaluationStatus,
      evaluationReference: null,
    },
    engine: {
      id: "meetshield-model-screening-boundary",
      version: PRETRAINED_SCREENING_ENGINE_VERSION,
    },
    preprocessing: {
      id: snapshot.visual.candidate.preprocessingVersion,
      version: PRETRAINED_SCREENING_ENGINE_VERSION,
      configuration: {
        runtimeRequirement: snapshot.visual.candidate.runtimeRequirement,
        licenseStatus: snapshot.visual.candidate.licenseStatus,
        assetStatus: snapshot.visual.candidate.assetStatus,
        inferenceMs: snapshot.visual.inferenceMs ?? null,
        rawLogit: snapshot.visual.rawLogit,
      },
    },
    explanation: {
      templateId: visualAvailable
        ? "model-screening.visual.available.v2"
        : "model-screening.visual.unavailable.v1",
      summary: visualAvailable
        ? `CommunityForensics ViT INT8 ONNX evaluated the visual stream locally (score ${(snapshot.visual.score ?? 0).toFixed(4)}).`
        : "Visual deepfake classifier screening is UNAVAILABLE for this session.",
      limitations: [
        snapshot.visual.failureReason ?? snapshot.visual.candidate.blockingReason,
        "Model scores are exploratory technical screening signals—never standalone proof of authenticity, identity, or manipulation.",
      ],
    },
  });

  const audioAvailable =
    snapshot.audio.status === "AVAILABLE" &&
    snapshot.audio.score !== null &&
    Number.isFinite(snapshot.audio.score);

  const audioRecord = EvidenceRecordSchema.parse({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    id: "audio-pretrained-spoof-screening",
    branch: "AUDIO_SIGNAL",
    category: "audio_spoof_model_screening",
    status: audioAvailable ? "AVAILABLE" : "UNAVAILABLE",
    measurement: {
      metric: "pretrained_audio_spoof_score",
      value: audioAvailable ? snapshot.audio.score : null,
      unit: "ratio",
    },
    sourceInterval: {
      timeBase: {
        stream: "AUDIO",
        clockId: "pretrained-audio-screening-clock",
        origin: "UNSPECIFIED",
        description: audioAvailable
          ? "64,600-sample 16 kHz mono window scored locally by AASIST ONNX."
          : "Pretrained audio spoof model did not produce a score; timing aligns only to session bounds.",
      },
      startSec: 0,
      endSec: validEnd,
    },
    quality: audioAvailable
      ? {
          status: "PASS",
          conditions: [
            {
              id: "PRETRAINED_AUDIO_CHECKPOINT_AVAILABILITY",
              status: "PASS",
              description: "MIT-licensed AASIST ONNX executed locally on 16 kHz PCM window.",
              observed: `${snapshot.audio.inferenceMs ?? 0} ms; spoof logit ${(snapshot.audio.rawLogit ?? 0).toFixed(3)}`,
            },
          ],
          summary: `Browser-local AASIST ONNX emitted uncalibrated spoof ratio ${(snapshot.audio.score ?? 0).toFixed(4)} (${snapshot.audio.label ?? "EVALUATED"}).`,
        }
      : {
          status: "UNASSESSED",
          conditions: [
            {
              id: "PRETRAINED_AUDIO_CHECKPOINT_AVAILABILITY",
              status: "NOT_EVALUATED",
              description:
                "Requires local Web Worker / ONNX WASM inference on a 16 kHz mono audio window.",
              observed: null,
            },
          ],
          summary: snapshot.audio.failureReason ?? snapshot.audio.candidate.blockingReason,
        },
    uncertainty: {
      kind: audioAvailable ? "QUALITATIVE" : "NOT_QUANTIFIED",
      lowerBound: null,
      upperBound: null,
      unit: null,
      intervalCoverage: null,
      explanation: audioAvailable
        ? "ASVspoof2019-trained AASIST softmax scores reflect relative uncalibrated logit difference and shift significantly under unseen codecs."
        : "Pretrained audio spoof score and calibration uncertainty are unavailable.",
    },
    method: {
      id: snapshot.audio.candidate.modelId,
      version: PRETRAINED_SCREENING_SCHEMA_VERSION,
      evaluationStatus: audioAvailable ? "EXPERIMENTAL" : snapshot.audio.candidate.evaluationStatus,
      evaluationReference: null,
    },
    engine: {
      id: "meetshield-model-screening-boundary",
      version: PRETRAINED_SCREENING_ENGINE_VERSION,
    },
    preprocessing: {
      id: snapshot.audio.candidate.preprocessingVersion,
      version: PRETRAINED_SCREENING_ENGINE_VERSION,
      configuration: {
        runtimeRequirement: snapshot.audio.candidate.runtimeRequirement,
        licenseStatus: snapshot.audio.candidate.licenseStatus,
        assetStatus: snapshot.audio.candidate.assetStatus,
        inferenceMs: snapshot.audio.inferenceMs ?? null,
        spoofLogit: snapshot.audio.rawLogit,
        bonafideLogit: snapshot.audio.secondaryLogit ?? null,
      },
    },
    explanation: {
      templateId: audioAvailable
        ? "model-screening.audio.available.v2"
        : "model-screening.audio.unavailable.v1",
      summary: audioAvailable
        ? `AASIST ONNX evaluated the 16 kHz audio window locally (spoof ratio ${(snapshot.audio.score ?? 0).toFixed(4)}).`
        : "Audio synthetic/spoof classifier screening is UNAVAILABLE for this session.",
      limitations: [
        snapshot.audio.failureReason ?? snapshot.audio.candidate.blockingReason,
        "Does not verify speaker identity or extract voiceprints; compressed call codecs can cause false positives.",
      ],
    },
  });

  return [visualRecord, audioRecord];
}
