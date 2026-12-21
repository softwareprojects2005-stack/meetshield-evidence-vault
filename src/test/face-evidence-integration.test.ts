import { afterEach, describe, expect, it, vi } from "vitest";

import { runBrowserForensicAnalysis } from "@/lib/forensic-engine";
import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  EvidenceRecordSchema,
} from "@/lib/forensic/evidence-schema";
import {
  adaptFaceObservationToEvidence,
  adaptFaceSamplingToEvidence,
  createFaceEvidenceBundle,
} from "@/lib/forensic/face-evidence-adapter";
import {
  FACE_MODEL_VERSION,
  FACE_SAMPLING_CONFIG_VERSION,
  FACE_SAMPLING_ENGINE_VERSION,
  FaceObservationSchema,
  type FaceObservation,
} from "@/lib/forensic/face-observation";
import {
  createFaceSamplingResult,
  createUnavailableFaceObservation,
  FACE_SAMPLE_COUNT,
} from "@/lib/forensic/face-sampling";
import { generateForensicPdfBlob } from "@/lib/pdf-report";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function makeObservation(params: {
  captureSequence: number;
  requestedTimestampSec?: number;
  actualTimestampSec: number | null;
  status: FaceObservation["status"];
  geometricPlausibility?: "AVAILABLE" | "UNAVAILABLE" | "INVALID";
}): FaceObservation {
  const requested = params.requestedTimestampSec ?? params.captureSequence + 0.5;
  if (
    params.status === "LANDMARKS_UNAVAILABLE" ||
    params.status === "INVALID_TIMESTAMP" ||
    params.status === "SAMPLING_FAILED" ||
    params.status === "PROCESSING_UNAVAILABLE" ||
    params.status === "CANCELLED"
  ) {
    return FaceObservationSchema.parse({
      schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
      observationId: `face-observation-${String(params.captureSequence + 1).padStart(3, "0")}`,
      captureSequence: params.captureSequence,
      requestedTimestampSec: requested,
      actualTimestampSec: params.status === "INVALID_TIMESTAMP" ? null : params.actualTimestampSec,
      status: params.status,
      processorStatus:
        params.status === "CANCELLED"
          ? "CANCELLED"
          : params.status === "PROCESSING_UNAVAILABLE"
            ? "UNAVAILABLE"
            : params.status === "SAMPLING_FAILED"
              ? "FAILED"
              : "AVAILABLE",
      frameWidth: 640,
      frameHeight: 360,
      detectedFaceCount: 0,
      faces: [],
      failureReason: `Synthetic ${params.status.toLowerCase()} condition.`,
    });
  }

  return FaceObservationSchema.parse({
    schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
    observationId: `face-observation-${String(params.captureSequence + 1).padStart(3, "0")}`,
    captureSequence: params.captureSequence,
    requestedTimestampSec: requested,
    actualTimestampSec: params.actualTimestampSec,
    status: params.status,
    processorStatus: "AVAILABLE",
    frameWidth: 640,
    frameHeight: 360,
    detectedFaceCount: params.status === "NO_FACE" ? 0 : params.status === "MULTIPLE_FACES" ? 2 : 1,
    faces:
      params.status === "NO_FACE"
        ? []
        : params.status === "MULTIPLE_FACES"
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
                xmin: 0.55,
                ymin: 0.1,
                xmax: 0.85,
                ymax: 0.6,
                landmarkCount: 478,
                landmarkCoverage: 1,
                geometricPlausibility: "AVAILABLE",
                faceSizeRatio: 0.15,
              },
            ]
          : [
              {
                faceIndex: 0,
                xmin: 0.25,
                ymin: 0.15,
                xmax: 0.75,
                ymax: 0.85,
                landmarkCount: params.geometricPlausibility === "INVALID" ? 12 : 478,
                landmarkCoverage: params.geometricPlausibility === "INVALID" ? 0.025 : 1,
                geometricPlausibility: params.geometricPlausibility ?? "AVAILABLE",
                faceSizeRatio: 0.35,
              },
            ],
    failureReason: null,
  });
}

describe("face evidence integration", () => {
  it("converts valid FACE_AVAILABLE observations and full 14-sample runs with distinct requested and actual timestamps", () => {
    const single = makeObservation({
      captureSequence: 0,
      requestedTimestampSec: 0.5,
      actualTimestampSec: 0.483,
      status: "FACE_AVAILABLE",
    });

    const pointRecord = adaptFaceObservationToEvidence(single);
    expect(EvidenceRecordSchema.safeParse(pointRecord).success).toBe(true);
    expect(pointRecord.status).toBe("AVAILABLE");
    expect(pointRecord.measurement).toEqual({
      metric: "detected_face_count",
      value: 1,
      unit: "faces",
    });
    expect(pointRecord.sourceInterval?.timeBase.clockId).toBe("video-html-media-timeline");
    expect(pointRecord.sourceInterval?.startSec).toBe(0.483);
    expect(pointRecord.sourceInterval?.requestedStartSec).toBe(0.5);
    expect(pointRecord.explanation.summary).toContain("not identity or authenticity");

    const fullObservations = Array.from({ length: FACE_SAMPLE_COUNT }, (_, index) =>
      makeObservation({
        captureSequence: index,
        requestedTimestampSec: index + 0.5,
        actualTimestampSec: index + 0.48,
        status: "FACE_AVAILABLE",
      }),
    );
    const result = createFaceSamplingResult(fullObservations, "AVAILABLE");
    expect(result.quality.status).toBe("AVAILABLE");

    const bundle = createFaceEvidenceBundle(result);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.evidence).toHaveLength(FACE_SAMPLE_COUNT + 7);
    expect(bundle.ruleTraces).toHaveLength(1);
    expect(bundle.ruleTraces[0]?.outcome).toBe("SATISFIED");
    const aggregateCoverage = bundle.evidence.find(({ id }) => id === "face-quality-001");
    expect(aggregateCoverage?.status).toBe("AVAILABLE");
    expect(aggregateCoverage?.sourceInterval?.startSec).toBe(0.48);
    expect(aggregateCoverage?.sourceInterval?.requestedStartSec).toBe(0.5);
  });

  it("represents NO_FACE observations with zero count and no negative manipulation interpretation", () => {
    const noFace = makeObservation({
      captureSequence: 2,
      actualTimestampSec: 2.5,
      status: "NO_FACE",
    });

    const record = adaptFaceObservationToEvidence(noFace);
    expect(record.status).toBe("AVAILABLE");
    expect(record.measurement.value).toBe(0);
    expect(record.explanation.summary).toMatch(/not evidence of manipulation/i);
    expect(record.explanation.limitations).toContain("No-face is not evidence of manipulation.");
  });

  it("represents MULTIPLE_FACES observations as INCONCLUSIVE without identity selection", () => {
    const multi = makeObservation({
      captureSequence: 3,
      actualTimestampSec: 3.5,
      status: "MULTIPLE_FACES",
    });

    const record = adaptFaceObservationToEvidence(multi);
    expect(record.status).toBe("INCONCLUSIVE");
    expect(record.measurement.value).toBe(2);
    expect(record.quality.status).toBe("FAIL");
    expect(
      record.quality.conditions.some((c) => c.id === "SINGLE_FACE" && c.status === "FAIL"),
    ).toBe(true);
    expect(record.explanation.summary).toMatch(/no primary identity/i);

    const result = createFaceSamplingResult([multi], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(result);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
  });

  it("preserves LANDMARKS_UNAVAILABLE as UNAVAILABLE with null measurement rather than zero", () => {
    const unavailable = makeObservation({
      captureSequence: 4,
      actualTimestampSec: 4.5,
      status: "LANDMARKS_UNAVAILABLE",
    });

    const record = adaptFaceObservationToEvidence(unavailable);
    expect(record.status).toBe("UNAVAILABLE");
    expect(record.measurement.value).toBeNull();
    expect(record.measurement.value).not.toBe(0);
    expect(record.quality.status).toBe("UNASSESSED");
    expect(record.quality.conditions.every((c) => c.status === "NOT_EVALUATED")).toBe(true);
  });

  it("represents INVALID_TIMESTAMP with null sourceInterval and null value while preserving requested timestamp", () => {
    const invalidTs = makeObservation({
      captureSequence: 5,
      requestedTimestampSec: 5.5,
      actualTimestampSec: null,
      status: "INVALID_TIMESTAMP",
    });

    const record = adaptFaceObservationToEvidence(invalidTs);
    expect(record.status).toBe("INSUFFICIENT_QUALITY");
    expect(record.measurement.value).toBeNull();
    expect(record.sourceInterval).toBeNull();
    expect(record.preprocessing.configuration["requestedTimestampSec"]).toBe(5.5);
    expect(record.preprocessing.configuration["actualTimestampSec"]).toBeNull();
    expect(record.quality.conditions.find((c) => c.id === "TIMESTAMP_VALID")?.status).toBe("FAIL");
  });

  it("marks insufficient sampling coverage and abstains explicitly", () => {
    const observations = [
      makeObservation({ captureSequence: 0, actualTimestampSec: 0.5, status: "FACE_AVAILABLE" }),
      makeObservation({ captureSequence: 1, actualTimestampSec: 1.5, status: "NO_FACE" }),
      makeObservation({ captureSequence: 2, actualTimestampSec: 2.5, status: "NO_FACE" }),
      makeObservation({ captureSequence: 3, actualTimestampSec: 3.5, status: "SAMPLING_FAILED" }),
    ];

    const result = createFaceSamplingResult(observations, "AVAILABLE");
    expect(result.quality.status).toBe("INSUFFICIENT_QUALITY");

    const bundle = createFaceEvidenceBundle(result);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
    expect(bundle.ruleTraces[0]?.abstentionReasons.length).toBeGreaterThan(0);

    const emptyBundle = createFaceEvidenceBundle(createFaceSamplingResult([], "AVAILABLE"));
    expect(EvidenceBundleSchema.safeParse(emptyBundle).success).toBe(true);
    expect(emptyBundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
  });

  it("handles worker and processing failures with null measurements and abstention", () => {
    const failedObs = createUnavailableFaceObservation({
      captureSequence: 0,
      requestedTimestampSec: 0.5,
      frameWidth: 640,
      frameHeight: 360,
      status: "PROCESSING_UNAVAILABLE",
      failureReason: "Model asset failed to load.",
      processorStatus: "UNAVAILABLE",
    });

    const point = adaptFaceObservationToEvidence(failedObs);
    expect(point.status).toBe("UNAVAILABLE");
    expect(point.measurement.value).toBeNull();
    expect(point.preprocessing.configuration["failureReason"]).toBe("Model asset failed to load.");

    const result = createFaceSamplingResult([failedObs], "UNAVAILABLE");
    const bundle = createFaceEvidenceBundle(result);
    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.evidence.every((record) => record.status === "UNAVAILABLE")).toBe(true);
    expect(bundle.evidence.every((record) => record.measurement.value === null)).toBe(true);
    expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
  });

  it("rejects partial pre-cancel observations so cancelled runs cannot produce AVAILABLE evidence", () => {
    const partialBeforeCancel = [
      makeObservation({ captureSequence: 0, actualTimestampSec: 0.5, status: "FACE_AVAILABLE" }),
      makeObservation({ captureSequence: 1, actualTimestampSec: 1.5, status: "FACE_AVAILABLE" }),
      makeObservation({ captureSequence: 2, actualTimestampSec: null, status: "CANCELLED" }),
    ];

    const cancelledPoint = adaptFaceObservationToEvidence(partialBeforeCancel[2]!);
    expect(cancelledPoint.status).toBe("UNAVAILABLE");
    expect(cancelledPoint.measurement.value).toBeNull();
    expect(cancelledPoint.sourceInterval).toBeNull();

    const cancelledResult = createFaceSamplingResult(partialBeforeCancel, "CANCELLED");
    const bundle = createFaceEvidenceBundle(cancelledResult);

    expect(EvidenceBundleSchema.safeParse(bundle).success).toBe(true);
    expect(bundle.evidence.some((record) => record.status === "AVAILABLE")).toBe(false);
    expect(bundle.evidence.every((record) => record.status === "UNAVAILABLE")).toBe(true);
    expect(bundle.evidence.every((record) => record.measurement.value === null)).toBe(true);
    expect(bundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");
    expect(bundle.ruleTraces[0]?.abstentionReasons[0]).toMatch(/cancelled/i);
  });

  it("preserves model, engine, and preprocessing provenance and keeps evaluationStatus EXPERIMENTAL", () => {
    const obs = makeObservation({
      captureSequence: 0,
      actualTimestampSec: 0.5,
      status: "FACE_AVAILABLE",
    });
    const record = adaptFaceObservationToEvidence(obs);

    expect(record.schemaVersion).toBe(EVIDENCE_SCHEMA_VERSION);
    expect(record.method).toEqual({
      id: "google-mediapipe-face-landmarker",
      version: FACE_MODEL_VERSION,
      evaluationStatus: "EXPERIMENTAL",
      evaluationReference: null,
    });
    expect(record.engine).toEqual({
      id: "meetshield-face-sampler",
      version: FACE_SAMPLING_ENGINE_VERSION,
    });
    expect(record.preprocessing.version).toBe(FACE_SAMPLING_CONFIG_VERSION);

    const aggregate = adaptFaceSamplingToEvidence(createFaceSamplingResult([obs], "AVAILABLE"));
    expect(aggregate.every((item) => item.method.version === FACE_MODEL_VERSION)).toBe(true);
    expect(aggregate.every((item) => item.method.evaluationReference === null)).toBe(true);
  });

  it("integrates with runBrowserForensicAnalysis without altering Phase 1 report or PDF compatibility", async () => {
    let assignedSource = "";
    const fakeVideo = new EventTarget() as HTMLVideoElement;
    let seekIndex = 0;
    Object.defineProperties(fakeVideo, {
      canPlayType: { value: () => "probably" },
      duration: { get: () => 14 },
      videoWidth: { get: () => 640 },
      videoHeight: { get: () => 360 },
      src: {
        get: () => assignedSource,
        set: (value: string) => {
          assignedSource = value;
          queueMicrotask(() => fakeVideo.dispatchEvent(new Event("loadedmetadata")));
        },
      },
      currentTime: {
        get: () => seekIndex++,
        set: () => {
          queueMicrotask(() => fakeVideo.dispatchEvent(new Event("seeked")));
        },
      },
      pause: { value: vi.fn() },
      load: { value: vi.fn() },
      removeAttribute: { value: vi.fn() },
    });

    const originalCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation(((name: string, ...args: unknown[]) => {
      if (name === "video") return fakeVideo;
      return originalCreateElement(name, ...(args as [ElementCreationOptions?]));
    }) as typeof document.createElement);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () =>
        ({
          drawImage: vi.fn(),
          getImageData: vi.fn(() => ({ data: new Uint8ClampedArray(160 * 90 * 4).fill(110) })),
        }) as unknown as CanvasRenderingContext2D,
    );
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:face-integration");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    const file = new File(
      [new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])],
      "integration.webm",
      { type: "video/webm" },
    );

    let capturedBundle: ReturnType<typeof createFaceEvidenceBundle> | undefined;
    const report = await runBrowserForensicAnalysis(
      file,
      undefined,
      undefined,
      undefined,
      (bundle) => {
        capturedBundle = bundle;
      },
    );

    expect(report.interpretation.outcome).toBe("INCONCLUSIVE");
    expect(capturedBundle).toBeDefined();
    if (!capturedBundle) throw new Error("Face evidence bundle callback was not invoked.");
    expect(EvidenceBundleSchema.safeParse(capturedBundle).success).toBe(true);
    expect(capturedBundle.ruleTraces[0]?.outcome).toBe("ABSTAINED");

    const { blob } = await generateForensicPdfBlob({
      caseRecord: {
        id: "11111111-1111-1111-1111-111111111111",
        owner_id: "22222222-2222-2222-2222-222222222222",
        title: "Phase 1 PDF Regression Check",
        source_context: "Ensure Phase 1 PDF contract remains unchanged.",
        status: "OPEN",
        created_at: "2026-12-08T00:00:00.000Z",
        updated_at: "2026-12-08T00:00:00.000Z",
      },
      caseReference: "MS-11111111",
      vault: {
        forensicReport: report,
        legacyForensicReport: false,
        retention: {
          policy: "ZERO_RETENTION",
          legalHoldReason: "",
          expiresAt: null,
          retainedMediaPath: null,
          retainedMediaName: null,
          retainedMediaBytes: 0,
          retainedMediaSha256: null,
          scanStatus: "NOT_RETAINED",
          updatedAt: "2026-12-08T00:00:00.000Z",
          autoPurgedAt: null,
        },
        decisions: [],
        auditTrail: [],
      },
      investigator: {
        name: "Investigator",
        email: "inv@meetshield.test",
        role: "LEAD_INVESTIGATOR",
        badgeId: "INV-222222",
        language: "en",
        timezone: "UTC",
      },
    });
    expect(blob.size).toBeGreaterThan(1500);
  });
});
