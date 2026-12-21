import type { FaceObservation } from "@/lib/forensic/face-observation";
import type { FaceSampler } from "@/lib/forensic/face-sampler";
import {
  RPPG_ACQUISITION_CONFIG_VERSION,
  RPPG_ACQUISITION_ENGINE_VERSION,
  RPPG_MAX_FRAME_COUNT,
  RPPG_TARGET_RATE_HZ,
  RppgAcquisitionResultSchema,
  aggregateRppgObservations,
  getRppgCandidateRegions,
  type RppgChannelObservation,
  type RppgAcquisitionResult,
  type RppgRegion,
} from "@/lib/forensic/rppg-observation";
import {
  RppgSpatialStabilityAccumulator,
  createUnassessedRppgSpatialStability,
} from "@/lib/forensic/rppg-spatial-stability";
import { abortError, seekVideoFrame, throwIfAborted } from "@/lib/forensic/shared-frame-sampling";

const EXTRACTION_WIDTH = 320;
const EXTRACTION_HEIGHT = 180;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function extractRegion(
  context: CanvasRenderingContext2D,
  canvasWidth: number,
  canvasHeight: number,
  observation: FaceObservation,
) {
  const face = observation.faces[0];
  if (!face) return null;

  const candidates = getRppgCandidateRegions(face, canvasWidth, canvasHeight);
  const extracted = candidates.map((region) => {
    const left = clamp(Math.floor(region.xmin * canvasWidth), 0, canvasWidth - 1);
    const top = clamp(Math.floor(region.ymin * canvasHeight), 0, canvasHeight - 1);
    const right = clamp(Math.ceil(region.xmax * canvasWidth), left + 1, canvasWidth);
    const bottom = clamp(Math.ceil(region.ymax * canvasHeight), top + 1, canvasHeight);
    const width = right - left;
    const height = bottom - top;
    const data = context.getImageData(left, top, width, height).data;
    let redSum = 0;
    let greenSum = 0;
    let blueSum = 0;
    let luminanceSum = 0;
    let saturationSum = 0;
    let usablePixels = 0;
    let clippedPixels = 0;
    let countedPixels = 0;

    for (let offset = 0; offset < data.length; offset += 4) {
      const red = data[offset] ?? 0;
      const green = data[offset + 1] ?? 0;
      const blue = data[offset + 2] ?? 0;
      const maximum = Math.max(red, green, blue);
      const minimum = Math.min(red, green, blue);
      const luminance = 0.299 * red + 0.587 * green + 0.114 * blue;
      const saturation = maximum === 0 ? 0 : (maximum - minimum) / 255;
      if (luminance >= 20 && luminance <= 235 && saturation >= 0.05 && saturation <= 0.95) {
        usablePixels++;
      }
      if (red >= 250 || green >= 250 || blue >= 250 || red <= 5 || green <= 5 || blue <= 5) {
        clippedPixels++;
      }
      redSum += red;
      greenSum += green;
      blueSum += blue;
      luminanceSum += luminance;
      saturationSum += saturation;
      countedPixels++;
    }

    const usablePixelFraction = countedPixels === 0 ? 0 : usablePixels / countedPixels;
    return {
      kind: region.kind,
      usablePixelFraction,
      redMean: countedPixels === 0 ? null : redSum / countedPixels,
      greenMean: countedPixels === 0 ? null : greenSum / countedPixels,
      blueMean: countedPixels === 0 ? null : blueSum / countedPixels,
      luminanceMean: countedPixels === 0 ? null : luminanceSum / countedPixels,
      saturationMean: countedPixels === 0 ? null : saturationSum / countedPixels,
      clippedPixelFraction: countedPixels === 0 ? null : clippedPixels / countedPixels,
    };
  });

  if (extracted.length === 0) return { candidates, selected: null };
  return {
    candidates,
    selected:
      extracted.sort((left, right) => right.usablePixelFraction - left.usablePixelFraction)[0] ??
      null,
  };
}

export async function acquireRppgObservations(params: {
  video: HTMLVideoElement;
  durationSec: number;
  frameWidth: number;
  frameHeight: number;
  faceSampler: FaceSampler;
  signal: AbortSignal | undefined;
}): Promise<RppgAcquisitionResult> {
  throwIfAborted(params.signal);
  if (!params.faceSampler) {
    throw new Error("Face sampler is required for rPPG acquisition.");
  }
  if (params.faceSampler.getStatus() === "CANCELLED") {
    return RppgAcquisitionResultSchema.parse({
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "CANCELLED",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations: [],
      quality: aggregateRppgObservations([], "CANCELLED"),
      spatialStability: createUnassessedRppgSpatialStability("CANCELLED", 0, [
        "Acquisition was cancelled before spatial sampling began.",
      ]),
      limitations: ["Acquisition was cancelled and no optical observations were retained."],
    });
  }

  if (params.faceSampler.getStatus() !== "AVAILABLE") {
    const status = params.faceSampler.getStatus() === "FAILED" ? "FAILED" : "UNAVAILABLE";
    return RppgAcquisitionResultSchema.parse({
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: status,
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations: [],
      quality: aggregateRppgObservations([], status),
      spatialStability: createUnassessedRppgSpatialStability(
        status === "FAILED" ? "FAILED" : "PROCESSING_UNAVAILABLE",
        0,
        ["The face/ROI processor did not provide frames for spatial assessment."],
      ),
      limitations: [
        params.faceSampler.getFailureReason() ??
          "The face/ROI processor was unavailable for rPPG acquisition.",
      ],
    });
  }

  const canvas = document.createElement("canvas");
  canvas.width = EXTRACTION_WIDTH;
  canvas.height = EXTRACTION_HEIGHT;
  let context: CanvasRenderingContext2D | null;
  try {
    context = canvas.getContext("2d", { willReadFrequently: true });
  } catch (error) {
    canvas.width = 0;
    canvas.height = 0;
    throw error;
  }
  if (!context) {
    canvas.width = 0;
    canvas.height = 0;
    return RppgAcquisitionResultSchema.parse({
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "FAILED",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations: [],
      quality: aggregateRppgObservations([], "FAILED"),
      spatialStability: createUnassessedRppgSpatialStability("FAILED", 0, [
        "The canvas context failed before spatial sampling began.",
      ]),
      limitations: ["A browser 2D canvas context was unavailable for pixel extraction."],
    });
  }

  const observations: RppgChannelObservation[] = [];
  const spatialAccumulator = new RppgSpatialStabilityAccumulator();
  const seenTimestamps = new Set<number>();
  const frameCount = Math.min(
    RPPG_MAX_FRAME_COUNT,
    Math.max(1, Math.ceil(params.durationSec * RPPG_TARGET_RATE_HZ)),
  );
  let acquisitionFailureReason: string | null = null;
  let canFinalizeSpatial = false;

  try {
    for (let index = 0; index < frameCount; index++) {
      throwIfAborted(params.signal);
      const requestedTimestampSec = Math.min(
        params.durationSec - 0.001,
        index / RPPG_TARGET_RATE_HZ,
      );
      if (requestedTimestampSec < 0) break;
      const actualTimestampSec = await seekVideoFrame(
        params.video,
        requestedTimestampSec,
        params.signal,
      );
      context.drawImage(params.video, 0, 0, canvas.width, canvas.height);

      const duplicate =
        !Number.isFinite(actualTimestampSec) ||
        actualTimestampSec < 0 ||
        actualTimestampSec > params.durationSec ||
        seenTimestamps.has(actualTimestampSec);
      if (duplicate) {
        spatialAccumulator.recordFrame({
          captureSequence: index,
          timestampSec: null,
          faceObservation: null,
          candidateRegions: [],
          selectedRegion: null,
        });
        observations.push({
          captureSequence: index,
          requestedTimestampSec,
          actualTimestampSec: null,
          redMean: null,
          greenMean: null,
          blueMean: null,
          usablePixelFraction: null,
          luminanceMean: null,
          saturationMean: null,
          clippedPixelFraction: null,
          roiKind: "FOREHEAD",
          valid: false,
          reason: "Post-seek timestamp was invalid or duplicated.",
        });
        continue;
      }
      seenTimestamps.add(actualTimestampSec);

      let bitmap: ImageBitmap | null = null;
      try {
        if (typeof createImageBitmap === "undefined") {
          throw new Error("ImageBitmap is unavailable.");
        }
        bitmap = await createImageBitmap(canvas);
        const faceObservation = await params.faceSampler.processFrame({
          bitmap,
          captureSequence: index,
          requestedTimestampSec,
          actualTimestampSec,
          frameWidth: canvas.width,
          frameHeight: canvas.height,
        });
        if (faceObservation.status !== "FACE_AVAILABLE") {
          spatialAccumulator.recordFrame({
            captureSequence: index,
            timestampSec: actualTimestampSec,
            faceObservation,
            candidateRegions: [],
            selectedRegion: null,
          });
          observations.push({
            captureSequence: index,
            requestedTimestampSec,
            actualTimestampSec,
            redMean: null,
            greenMean: null,
            blueMean: null,
            usablePixelFraction: null,
            luminanceMean: null,
            saturationMean: null,
            clippedPixelFraction: null,
            roiKind: "FOREHEAD",
            valid: false,
            reason:
              faceObservation.status === "MULTIPLE_FACES"
                ? "Multiple faces were present; no subject was selected."
                : faceObservation.status === "NO_FACE"
                  ? "No face was detected in the frame."
                  : "Face tracking was unavailable or unstable.",
          });
          continue;
        }

        const extracted = extractRegion(context, canvas.width, canvas.height, faceObservation);
        const selected = extracted?.selected ?? null;
        const candidates: readonly RppgRegion[] = extracted?.candidates ?? [];
        spatialAccumulator.recordFrame({
          captureSequence: index,
          timestampSec: actualTimestampSec,
          faceObservation,
          candidateRegions: candidates,
          selectedRegion: selected?.kind ?? null,
        });
        if (!selected) {
          observations.push({
            captureSequence: index,
            requestedTimestampSec,
            actualTimestampSec,
            redMean: null,
            greenMean: null,
            blueMean: null,
            usablePixelFraction: null,
            luminanceMean: null,
            saturationMean: null,
            clippedPixelFraction: null,
            roiKind: "FOREHEAD",
            valid: false,
            reason: "No sufficiently large candidate skin region was available.",
          });
          continue;
        }

        observations.push({
          captureSequence: index,
          requestedTimestampSec,
          actualTimestampSec,
          redMean: selected.redMean,
          greenMean: selected.greenMean,
          blueMean: selected.blueMean,
          usablePixelFraction: selected.usablePixelFraction,
          luminanceMean: selected.luminanceMean,
          saturationMean: selected.saturationMean,
          clippedPixelFraction: selected.clippedPixelFraction,
          roiKind: selected.kind,
          valid:
            selected.usablePixelFraction >= 0.5 &&
            selected.luminanceMean !== null &&
            selected.luminanceMean >= 20 &&
            selected.luminanceMean <= 235 &&
            selected.clippedPixelFraction !== null &&
            selected.clippedPixelFraction <= 0.05,
          reason:
            selected.usablePixelFraction < 0.5
              ? "ROI usable-pixel coverage was below the minimum acquisition screen."
              : selected.luminanceMean === null ||
                  selected.luminanceMean < 20 ||
                  selected.luminanceMean > 235
                ? "ROI exposure was outside the acquisition screening range."
                : selected.clippedPixelFraction !== null && selected.clippedPixelFraction > 0.05
                  ? "ROI clipping exceeded the acquisition screening limit."
                  : null,
        });
      } catch (error) {
        throwIfAborted(params.signal);
        spatialAccumulator.recordFrame({
          captureSequence: index,
          timestampSec: actualTimestampSec,
          faceObservation: null,
          candidateRegions: [],
          selectedRegion: null,
        });
        observations.push({
          captureSequence: index,
          requestedTimestampSec,
          actualTimestampSec,
          redMean: null,
          greenMean: null,
          blueMean: null,
          usablePixelFraction: null,
          luminanceMean: null,
          saturationMean: null,
          clippedPixelFraction: null,
          roiKind: "FOREHEAD",
          valid: false,
          reason:
            error instanceof Error
              ? `Frame acquisition failed: ${error.message}`
              : "Frame acquisition failed.",
        });
      } finally {
        bitmap?.close();
      }
    }
    canFinalizeSpatial = true;
  } catch (error) {
    if (params.signal?.aborted || (error instanceof Error && error.name === abortError().name)) {
      throw abortError();
    }
    acquisitionFailureReason =
      error instanceof Error ? error.message : "An unexpected frame acquisition error occurred.";
    canFinalizeSpatial = true;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    if (!canFinalizeSpatial) spatialAccumulator.clear();
  }

  const processorStatus = acquisitionFailureReason === null ? "AVAILABLE" : "FAILED";
  const quality = aggregateRppgObservations(observations, processorStatus);
  const spatialStability = spatialAccumulator.finish(processorStatus);
  return RppgAcquisitionResultSchema.parse({
    engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
    configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
    processorStatus,
    targetRateHz: RPPG_TARGET_RATE_HZ,
    observations,
    quality,
    spatialStability,
    limitations: [
      "Acquisition provides exploratory RGB channel traces only.",
      "No heart-rate, pulse, SpO2, blood-pressure or physiological estimate was produced.",
      "Quality screens are not scientifically validated and do not prove authenticity or identity.",
      `The ${RPPG_TARGET_RATE_HZ} Hz target is nominal; only actual post-seek timestamps are represented.`,
      ...(acquisitionFailureReason === null
        ? []
        : [`Acquisition failed before completion: ${acquisitionFailureReason}`]),
    ],
  });
}
