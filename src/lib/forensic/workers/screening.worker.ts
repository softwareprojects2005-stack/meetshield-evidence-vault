import * as ort from "onnxruntime-web/wasm";

export const SCREENING_WORKER_VERSION = "meetshield-onnx-screening-worker-v1";

type ScreeningWorkerRequest =
  | {
      kind: "initVisual";
      requestId: string;
      wasmRoot: string;
      modelAssetPath: string;
    }
  | {
      kind: "initAudio";
      requestId: string;
      wasmRoot: string;
      modelAssetPath: string;
    }
  | {
      kind: "scoreVisual";
      requestId: string;
      tensorData: Float32Array;
      width: number;
      height: number;
    }
  | {
      kind: "scoreAudio";
      requestId: string;
      samples: Float32Array;
    }
  | {
      kind: "close";
      requestId: string;
    };

type ScreeningWorkerResponse =
  | { kind: "visual-initialized"; requestId: string; initMs: number }
  | { kind: "audio-initialized"; requestId: string; initMs: number }
  | {
      kind: "visual-scored";
      requestId: string;
      rawLogit: number;
      sigmoidScore: number;
      inferenceMs: number;
    }
  | {
      kind: "audio-scored";
      requestId: string;
      spoofLogit: number;
      bonafideLogit: number;
      spoofScore: number;
      inferenceMs: number;
    }
  | { kind: "closed"; requestId: string }
  | { kind: "error"; requestId: string; message: string };

let visualSession: ort.InferenceSession | null = null;
let audioSession: ort.InferenceSession | null = null;
let closeRequested = false;
let visualGeneration = 0;
let audioGeneration = 0;

function configureOrtWasm(wasmRoot: string): void {
  const normalizedRoot = wasmRoot.endsWith("/") ? wasmRoot : `${wasmRoot}/`;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.simd = true;
  ort.env.wasm.proxy = false;
  // Pass only `wasm` so onnxruntime-web/wasm uses its bundled Emscripten glue (`io`)
  // instead of issuing a dynamic ESM `import("/ort-wasm/*.mjs")` rejected by Vite & strict CSP.
  ort.env.wasm.wasmPaths = {
    wasm: `${normalizedRoot}ort-wasm-simd-threaded.wasm`,
  };
}

async function fetchModelBytes(modelAssetPath: string): Promise<Uint8Array> {
  const response = await fetch(modelAssetPath);
  if (!response.ok) {
    throw new Error(`Model fetch failed (${response.status}) for ${modelAssetPath}.`);
  }
  const buffer = await response.arrayBuffer();
  return new Uint8Array(buffer);
}

self.onmessage = async (event: MessageEvent<ScreeningWorkerRequest>) => {
  const request = event.data;
  try {
    if (request.kind === "close") {
      closeRequested = true;
      visualGeneration += 1;
      audioGeneration += 1;
      const v = visualSession;
      const a = audioSession;
      visualSession = null;
      audioSession = null;
      await Promise.allSettled([v?.release(), a?.release()]);
      self.postMessage({
        kind: "closed",
        requestId: request.requestId,
      } satisfies ScreeningWorkerResponse);
      return;
    }

    if (closeRequested) {
      self.postMessage({
        kind: "error",
        requestId: request.requestId,
        message: "Screening worker is closing.",
      } satisfies ScreeningWorkerResponse);
      return;
    }

    if (request.kind === "initVisual") {
      const generation = ++visualGeneration;
      configureOrtWasm(request.wasmRoot);
      const t0 = performance.now();
      const bytes = await fetchModelBytes(request.modelAssetPath);
      if (closeRequested || generation !== visualGeneration) return;
      const candidate = await ort.InferenceSession.create(bytes, {
        executionProviders: ["wasm"],
      });
      if (closeRequested || generation !== visualGeneration) {
        await candidate.release().catch(() => {});
        return;
      }
      await visualSession?.release().catch(() => {});
      visualSession = candidate;
      self.postMessage({
        kind: "visual-initialized",
        requestId: request.requestId,
        initMs: Number((performance.now() - t0).toFixed(1)),
      } satisfies ScreeningWorkerResponse);
      return;
    }

    if (request.kind === "initAudio") {
      const generation = ++audioGeneration;
      configureOrtWasm(request.wasmRoot);
      const t0 = performance.now();
      const bytes = await fetchModelBytes(request.modelAssetPath);
      if (closeRequested || generation !== audioGeneration) return;
      const candidate = await ort.InferenceSession.create(bytes, {
        executionProviders: ["wasm"],
      });
      if (closeRequested || generation !== audioGeneration) {
        await candidate.release().catch(() => {});
        return;
      }
      await audioSession?.release().catch(() => {});
      audioSession = candidate;
      self.postMessage({
        kind: "audio-initialized",
        requestId: request.requestId,
        initMs: Number((performance.now() - t0).toFixed(1)),
      } satisfies ScreeningWorkerResponse);
      return;
    }

    if (request.kind === "scoreVisual") {
      if (!visualSession) {
        throw new Error("Visual ONNX screening session is not initialized.");
      }
      const inputName = visualSession.inputNames[0] ?? "pixel_values";
      const outputName = visualSession.outputNames[0] ?? "logits";
      const t0 = performance.now();
      const tensor = new ort.Tensor("float32", request.tensorData, [
        1,
        3,
        request.height,
        request.width,
      ]);
      const outputs = await visualSession.run({ [inputName]: tensor });
      const inferenceMs = Number((performance.now() - t0).toFixed(1));
      const outTensor = outputs[outputName];
      const rawLogit = Number(outTensor?.data?.[0] ?? Number.NaN);
      if (!Number.isFinite(rawLogit)) {
        throw new Error("Visual screening model produced a non-finite logit.");
      }
      const sigmoidScore = Number((1 / (1 + Math.exp(-rawLogit))).toFixed(6));
      self.postMessage({
        kind: "visual-scored",
        requestId: request.requestId,
        rawLogit: Number(rawLogit.toFixed(6)),
        sigmoidScore,
        inferenceMs,
      } satisfies ScreeningWorkerResponse);
      return;
    }

    if (request.kind === "scoreAudio") {
      if (!audioSession) {
        throw new Error("Audio ONNX screening session is not initialized.");
      }
      const inputName = audioSession.inputNames[0] ?? "wav";
      const outputName = audioSession.outputNames[0] ?? "logits";
      const t0 = performance.now();
      const tensor = new ort.Tensor("float32", request.samples, [1, request.samples.length]);
      const outputs = await audioSession.run({ [inputName]: tensor });
      const inferenceMs = Number((performance.now() - t0).toFixed(1));
      const outTensor = outputs[outputName];
      const spoofLogit = Number(outTensor?.data?.[0] ?? Number.NaN);
      const bonafideLogit = Number(outTensor?.data?.[1] ?? Number.NaN);
      if (!Number.isFinite(spoofLogit) || !Number.isFinite(bonafideLogit)) {
        throw new Error("Audio spoof screening model produced non-finite logits.");
      }
      const maxLogit = Math.max(spoofLogit, bonafideLogit);
      const expSpoof = Math.exp(spoofLogit - maxLogit);
      const expBonafide = Math.exp(bonafideLogit - maxLogit);
      const spoofScore = Number((expSpoof / (expSpoof + expBonafide)).toFixed(6));
      self.postMessage({
        kind: "audio-scored",
        requestId: request.requestId,
        spoofLogit: Number(spoofLogit.toFixed(6)),
        bonafideLogit: Number(bonafideLogit.toFixed(6)),
        spoofScore,
        inferenceMs,
      } satisfies ScreeningWorkerResponse);
    }
  } catch (error) {
    self.postMessage({
      kind: "error",
      requestId: request.requestId,
      message: error instanceof Error ? error.message : "ONNX screening worker error.",
    } satisfies ScreeningWorkerResponse);
  }
};
