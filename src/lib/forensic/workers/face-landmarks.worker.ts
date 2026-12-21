import {
  FilesetResolver,
  FaceLandmarker,
  type FaceLandmarkerResult,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";

type WorkerRequest =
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

type WorkerResponse =
  | { kind: "initialized"; requestId: string }
  | {
      kind: "processed";
      requestId: string;
      faceObservation: unknown;
    }
  | { kind: "error"; requestId: string; message: string }
  | { kind: "closed"; requestId: string };

let landmarker: FaceLandmarker | null = null;
let initializationPromise: Promise<void> | null = null;
let initializationGeneration = 0;
let closeRequested = false;

const EXPECTED_LANDMARK_COUNT = 478;

const nativeFetch = globalThis.fetch?.bind(globalThis);
if (nativeFetch) {
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("odml.pa.googleapis.com")) {
      return Promise.reject(new Error("MeetShield analytics endpoint blocked."));
    }
    return nativeFetch(input, init);
  }) as typeof fetch;
}

const originalXhrOpen = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (
  method: string,
  url: string | URL,
  async?: boolean,
  username?: string | null,
  password?: string | null,
) {
  const resolvedUrl = typeof url === "string" ? url : url.href;
  if (resolvedUrl.includes("odml.pa.googleapis.com")) {
    throw new Error("MeetShield analytics endpoint blocked.");
  }
  return originalXhrOpen.call(this, method, url, async ?? true, username, password);
};

function deriveFaceGeometry(
  landmarks: NormalizedLandmark[],
  faceIndex: number,
): {
  faceIndex: number;
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
  landmarkCount: number;
  landmarkCoverage: number;
  geometricPlausibility: "AVAILABLE" | "UNAVAILABLE" | "INVALID";
  faceSizeRatio: number;
} {
  if (landmarks.length === 0) {
    return {
      faceIndex,
      xmin: 0,
      ymin: 0,
      xmax: 0,
      ymax: 0,
      landmarkCount: 0,
      landmarkCoverage: 0,
      geometricPlausibility: "UNAVAILABLE",
      faceSizeRatio: 0,
    };
  }

  const finite = landmarks.filter(
    (landmark) =>
      Number.isFinite(landmark.x) &&
      Number.isFinite(landmark.y) &&
      (landmark.z === undefined || Number.isFinite(landmark.z)),
  );
  const xs = finite.map((landmark) => landmark.x).filter((value) => value >= 0 && value <= 1);
  const ys = finite.map((landmark) => landmark.y).filter((value) => value >= 0 && value <= 1);
  const coverage = Math.min(1, finite.length / EXPECTED_LANDMARK_COUNT);
  if (xs.length === 0 || ys.length === 0) {
    return {
      faceIndex,
      xmin: 0,
      ymin: 0,
      xmax: 0,
      ymax: 0,
      landmarkCount: finite.length,
      landmarkCoverage: coverage,
      geometricPlausibility: "INVALID",
      faceSizeRatio: 0,
    };
  }

  const xmin = Math.min(...xs);
  const ymin = Math.min(...ys);
  const xmax = Math.max(...xs);
  const ymax = Math.max(...ys);
  const width = Math.max(0, xmax - xmin);
  const height = Math.max(0, ymax - ymin);
  const faceSizeRatio = Math.min(1, width * height);
  const geometricPlausibility =
    coverage >= 0.5 && width > 0 && height > 0 ? "AVAILABLE" : "INVALID";

  return {
    faceIndex,
    xmin,
    ymin,
    xmax,
    ymax,
    landmarkCount: finite.length,
    landmarkCoverage: coverage,
    geometricPlausibility,
    faceSizeRatio,
  };
}

function processResult(
  result: FaceLandmarkerResult,
  request: Extract<WorkerRequest, { kind: "process" }>,
): unknown {
  const faces = result.faceLandmarks.map((landmarks, faceIndex) =>
    deriveFaceGeometry(landmarks, faceIndex),
  );
  const status =
    faces.length === 0 ? "NO_FACE" : faces.length === 1 ? "FACE_AVAILABLE" : "MULTIPLE_FACES";

  return {
    schemaVersion: "meetshield-face-sampler-v1",
    observationId: `face-observation-${String(request.captureSequence + 1).padStart(3, "0")}`,
    captureSequence: request.captureSequence,
    requestedTimestampSec: request.requestedTimestampSec,
    actualTimestampSec: request.actualTimestampSec,
    status,
    processorStatus: "AVAILABLE",
    frameWidth: request.frameWidth,
    frameHeight: request.frameHeight,
    detectedFaceCount: faces.length,
    faces,
    failureReason: null,
  };
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  try {
    if (request.kind === "init") {
      const generation = ++initializationGeneration;
      initializationPromise = (async () => {
        let candidate: FaceLandmarker | null = null;
        try {
          const vision = await FilesetResolver.forVisionTasks(request.wasmRoot, true);
          if (closeRequested || generation !== initializationGeneration) return;
          candidate = await FaceLandmarker.createFromOptions(vision, {
            baseOptions: { modelAssetPath: request.modelAssetPath },
            runningMode: "IMAGE",
            numFaces: 5,
            outputFaceBlendshapes: false,
            outputFacialTransformationMatrixes: false,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          });
          if (closeRequested || generation !== initializationGeneration) {
            candidate.close();
            return;
          }
          landmarker = candidate;
          const response: WorkerResponse = { kind: "initialized", requestId: request.requestId };
          self.postMessage(response);
        } catch (error) {
          if (!closeRequested && generation === initializationGeneration) {
            const response: WorkerResponse = {
              kind: "error",
              requestId: request.requestId,
              message:
                error instanceof Error ? error.message : "Face processor initialization failed.",
            };
            self.postMessage(response);
          }
        }
      })();
      await initializationPromise;
      return;
    }
    if (request.kind === "close") {
      closeRequested = true;
      initializationGeneration++;
      landmarker?.close();
      landmarker = null;
      const response: WorkerResponse = { kind: "closed", requestId: request.requestId };
      self.postMessage(response);
      return;
    }
    if (closeRequested) {
      request.bitmap.close();
      const response: WorkerResponse = {
        kind: "error",
        requestId: request.requestId,
        message: "The face processor is closing.",
      };
      self.postMessage(response);
      return;
    }
    if (!landmarker) {
      request.bitmap.close();
      const response: WorkerResponse = {
        kind: "error",
        requestId: request.requestId,
        message: "The face processor is not initialized.",
      };
      self.postMessage(response);
      return;
    }
    try {
      const result = landmarker.detect(request.bitmap);
      const response: WorkerResponse = {
        kind: "processed",
        requestId: request.requestId,
        faceObservation: processResult(result, request),
      };
      self.postMessage(response);
    } finally {
      request.bitmap.close();
    }
  } catch (error) {
    const response: WorkerResponse = {
      kind: "error",
      requestId: request.requestId,
      message: error instanceof Error ? error.message : "Face processor initialization failed.",
    };
    self.postMessage(response);
  }
};
