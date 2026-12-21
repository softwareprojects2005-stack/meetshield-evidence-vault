import type { EvidenceBundle, EvidenceRecord, RuleTrace } from "@/lib/forensic/evidence-schema";
import type {
  FaceGeometry,
  FaceObservation,
  FaceSamplingResult,
} from "@/lib/forensic/face-observation";

export type EvidenceStatusFilter =
  "ALL" | "AVAILABLE" | "INCONCLUSIVE" | "INSUFFICIENT_QUALITY" | "UNAVAILABLE";

export type EvidenceBranchFilter =
  | "ALL"
  | "FACE_MOTION"
  | "AUDIO_SIGNAL"
  | "RPPG"
  | "MEDIA_QUALITY"
  | "AUDIO_VIDEO_SYNCHRONIZATION"
  | "EVIDENCE_FUSION";

export type EvidenceOverviewMetrics = {
  totalRecords: number;
  pointObservationCount: number;
  qualityMetricCount: number;
  availableCount: number;
  unavailableCount: number;
  insufficientQualityCount: number;
  inconclusiveCount: number;
  abstainedTraceCount: number;
  inconclusiveTraceCount: number;
  abstainedOrInconclusiveCount: number;
  schemaVersion: string;
  methods: Array<{
    id: string;
    version: string;
    evaluationStatus: string;
    evaluationReference: string | null;
  }>;
  engines: Array<{ id: string; version: string }>;
};

export type ChronologicalTimelineItem = {
  kind: "OBSERVATION";
  record: EvidenceRecord;
  sourceClockId: string | null;
  actualTimestampSec: number | null;
  requestedTimestampSec: number | null;
  timestampDriftSec: number | null;
  observationStatusLabel: string;
  gapFromPreviousSec: number | null;
};

export type TimelineGapNotice = {
  id: string;
  fromSec: number;
  toSec: number;
  durationSec: number;
};

export type ChronologicalReviewTimeline = {
  placed: ChronologicalTimelineItem[];
  unplaced: ChronologicalTimelineItem[];
  gaps: TimelineGapNotice[];
  insufficientIntervals: EvidenceRecord[];
};

export type InspectedObservationDetails = {
  record: EvidenceRecord;
  observationStatusLabel: string;
  requestedTimestampSec: number | null;
  actualTimestampSec: number | null;
  sourceStream: string | null;
  clockId: string | null;
  clockOrigin: string | null;
  faceCount: number | null;
  boundingBoxes: Array<{
    faceIndex: number;
    xmin: number;
    ymin: number;
    xmax: number;
    ymax: number;
    landmarkCount: number;
    landmarkCoverage: number;
    geometricPlausibility: FaceGeometry["geometricPlausibility"];
    faceSizeRatio: number;
  }>;
  landmarkCoverage: number | null;
  faceSizeRatio: number | null;
  failureReason: string | null;
};

export function formatObservationCategoryLabel(category: string): string {
  if (category === "rppg_acquisition_observation") {
    return "RPPG_ACQUISITION_FRAME";
  }
  const prefix = "face_observation.";
  if (category.startsWith(prefix)) {
    return category.slice(prefix.length).toUpperCase();
  }
  return category.toUpperCase();
}

function readNumericConfig(
  config: Record<string, string | number | boolean | null>,
  key: string,
): number | null {
  const value = config[key];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readStringConfig(
  config: Record<string, string | number | boolean | null>,
  key: string,
): string | null {
  const value = config[key];
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function deriveEvidenceOverview(bundle: EvidenceBundle): EvidenceOverviewMetrics {
  const pointObservations = bundle.evidence.filter(
    (r) =>
      r.branch === "FACE_MOTION" ||
      r.branch === "AUDIO_SIGNAL" ||
      r.category === "rppg_acquisition_observation",
  );
  const qualityMetrics = bundle.evidence.filter(
    (r) =>
      r.branch !== "FACE_MOTION" &&
      r.branch !== "AUDIO_SIGNAL" &&
      r.category !== "rppg_acquisition_observation",
  );

  const availableCount = bundle.evidence.filter((r) => r.status === "AVAILABLE").length;
  const unavailableCount = bundle.evidence.filter((r) => r.status === "UNAVAILABLE").length;
  const insufficientQualityCount = bundle.evidence.filter(
    (r) => r.status === "INSUFFICIENT_QUALITY",
  ).length;
  const inconclusiveCount = bundle.evidence.filter((r) => r.status === "INCONCLUSIVE").length;

  const abstainedTraceCount = bundle.ruleTraces.filter((t) => t.outcome === "ABSTAINED").length;
  const inconclusiveTraceCount = bundle.ruleTraces.filter(
    (t) => t.outcome === "INCONCLUSIVE",
  ).length;

  const methodMap = new Map<
    string,
    {
      id: string;
      version: string;
      evaluationStatus: string;
      evaluationReference: string | null;
    }
  >();
  const engineMap = new Map<string, { id: string; version: string }>();

  for (const record of bundle.evidence) {
    const mKey = `${record.method.id}@${record.method.version}`;
    if (!methodMap.has(mKey)) {
      methodMap.set(mKey, { ...record.method });
    }
    const eKey = `${record.engine.id}@${record.engine.version}`;
    if (!engineMap.has(eKey)) {
      engineMap.set(eKey, { ...record.engine });
    }
  }

  return {
    totalRecords: bundle.evidence.length,
    pointObservationCount: pointObservations.length,
    qualityMetricCount: qualityMetrics.length,
    availableCount,
    unavailableCount,
    insufficientQualityCount,
    inconclusiveCount,
    abstainedTraceCount,
    inconclusiveTraceCount,
    abstainedOrInconclusiveCount: inconclusiveCount + abstainedTraceCount + inconclusiveTraceCount,
    schemaVersion: bundle.schemaVersion,
    methods: [...methodMap.values()],
    engines: [...engineMap.values()],
  };
}

export function buildChronologicalReviewTimeline(
  bundle: EvidenceBundle,
  minNotableGapSec = 0.001,
): ChronologicalReviewTimeline {
  const pointRecords = bundle.evidence.filter(
    (r) =>
      r.branch === "FACE_MOTION" ||
      r.branch === "AUDIO_SIGNAL" ||
      r.category === "rppg_acquisition_observation",
  );
  const sourceRecords = pointRecords.length > 0 ? pointRecords : bundle.evidence;

  const placedRaw: ChronologicalTimelineItem[] = [];
  const unplaced: ChronologicalTimelineItem[] = [];

  for (const record of sourceRecords) {
    const actualTimestampSec =
      record.sourceInterval?.startSec ??
      readNumericConfig(record.preprocessing.configuration, "actualTimestampSec");
    const requestedTimestampSec =
      record.sourceInterval?.requestedStartSec ??
      readNumericConfig(record.preprocessing.configuration, "requestedTimestampSec");

    const timestampDriftSec =
      actualTimestampSec !== null && requestedTimestampSec !== null
        ? Number((actualTimestampSec - requestedTimestampSec).toFixed(3))
        : null;

    const item: ChronologicalTimelineItem = {
      kind: "OBSERVATION",
      record,
      sourceClockId: record.sourceInterval?.timeBase.clockId ?? null,
      actualTimestampSec,
      requestedTimestampSec,
      timestampDriftSec,
      observationStatusLabel: formatObservationCategoryLabel(record.category),
      gapFromPreviousSec: null,
    };

    if (actualTimestampSec !== null && record.sourceInterval !== null) {
      placedRaw.push(item);
    } else {
      unplaced.push(item);
    }
  }

  placedRaw.sort((a, b) => {
    const clockDiff = (a.sourceClockId ?? "").localeCompare(b.sourceClockId ?? "");
    if (clockDiff !== 0) return clockDiff;
    const diff = (a.actualTimestampSec ?? 0) - (b.actualTimestampSec ?? 0);
    if (diff !== 0) return diff;
    const seqA = readNumericConfig(a.record.preprocessing.configuration, "captureSequence") ?? 0;
    const seqB = readNumericConfig(b.record.preprocessing.configuration, "captureSequence") ?? 0;
    return seqA - seqB;
  });

  unplaced.sort((a, b) => {
    const reqA = a.requestedTimestampSec ?? Number.MAX_SAFE_INTEGER;
    const reqB = b.requestedTimestampSec ?? Number.MAX_SAFE_INTEGER;
    return reqA - reqB;
  });

  const gaps: TimelineGapNotice[] = [];
  const placed = placedRaw.map((item, index) => {
    if (index === 0) return item;
    const prev = placedRaw[index - 1];
    if (
      !prev ||
      prev.actualTimestampSec === null ||
      item.actualTimestampSec === null ||
      prev.sourceClockId !== item.sourceClockId
    ) {
      return item;
    }
    const previousEndSec = prev.record.sourceInterval?.endSec ?? prev.actualTimestampSec;
    const delta = Number((item.actualTimestampSec - previousEndSec).toFixed(3));
    if (delta > minNotableGapSec) {
      gaps.push({
        id: `gap-${prev.record.id}-${item.record.id}`,
        fromSec: previousEndSec,
        toSec: item.actualTimestampSec,
        durationSec: delta,
      });
    }
    return {
      ...item,
      gapFromPreviousSec: delta > minNotableGapSec ? delta : null,
    };
  });

  const insufficientIntervals = sourceRecords.filter(
    (record) => record.status === "INSUFFICIENT_QUALITY" || record.status === "INCONCLUSIVE",
  );

  return {
    placed,
    unplaced,
    gaps,
    insufficientIntervals,
  };
}

export function extractObservationDetails(
  record: EvidenceRecord,
  faceSampling?: FaceSamplingResult | null,
): InspectedObservationDetails {
  const config = record.preprocessing.configuration;
  const captureSeq = readNumericConfig(config, "captureSequence");
  const matchedObservation: FaceObservation | undefined =
    faceSampling && captureSeq !== null
      ? faceSampling.observations.find((obs) => obs.captureSequence === captureSeq)
      : undefined;

  const actualTimestampSec =
    record.sourceInterval?.startSec ?? readNumericConfig(config, "actualTimestampSec");
  const requestedTimestampSec =
    record.sourceInterval?.requestedStartSec ?? readNumericConfig(config, "requestedTimestampSec");

  const faceCount =
    record.measurement.metric === "detected_face_count" ? record.measurement.value : null;

  const boundingBoxes =
    matchedObservation && record.status !== "UNAVAILABLE"
      ? matchedObservation.faces.map((face) => ({
          faceIndex: face.faceIndex,
          xmin: face.xmin,
          ymin: face.ymin,
          xmax: face.xmax,
          ymax: face.ymax,
          landmarkCount: face.landmarkCount,
          landmarkCoverage: face.landmarkCoverage,
          geometricPlausibility: face.geometricPlausibility,
          faceSizeRatio: face.faceSizeRatio,
        }))
      : [];

  return {
    record,
    observationStatusLabel: formatObservationCategoryLabel(record.category),
    requestedTimestampSec,
    actualTimestampSec,
    sourceStream: record.sourceInterval?.timeBase.stream ?? null,
    clockId: record.sourceInterval?.timeBase.clockId ?? null,
    clockOrigin: record.sourceInterval?.timeBase.origin ?? null,
    faceCount,
    boundingBoxes,
    landmarkCoverage:
      boundingBoxes[0]?.landmarkCoverage ?? readNumericConfig(config, "landmarkCoverage"),
    faceSizeRatio: boundingBoxes[0]?.faceSizeRatio ?? readNumericConfig(config, "faceSizeRatio"),
    failureReason: matchedObservation?.failureReason ?? readStringConfig(config, "failureReason"),
  };
}

export function filterEvidenceRecords(
  records: EvidenceRecord[],
  statusFilter: EvidenceStatusFilter,
  branchFilter: EvidenceBranchFilter,
  searchQuery = "",
): EvidenceRecord[] {
  const normalizedQuery = searchQuery.trim().toLowerCase();
  return records.filter((record) => {
    if (statusFilter !== "ALL" && record.status !== statusFilter) return false;
    if (branchFilter !== "ALL" && record.branch !== branchFilter) return false;
    if (!normalizedQuery) return true;

    const searchableValues: Array<string | null | undefined> = [
      record.id,
      record.branch,
      record.category,
      record.status,
      record.measurement.metric,
      record.measurement.unit,
      record.method.id,
      record.method.version,
      record.engine.id,
      record.engine.version,
      record.preprocessing.id,
      record.preprocessing.version,
      ...Object.values(record.preprocessing.configuration).filter(
        (value): value is string => typeof value === "string",
      ),
      record.sourceInterval?.timeBase.stream,
      record.sourceInterval?.timeBase.clockId,
      record.sourceInterval?.timeBase.origin,
      record.sourceInterval?.timeBase.description,
      record.quality.summary,
      ...record.quality.conditions.flatMap((condition) => [
        condition.id,
        condition.status,
        condition.description,
        condition.observed,
      ]),
      record.uncertainty.kind,
      record.uncertainty.explanation,
      record.explanation.templateId,
      record.explanation.summary,
      ...record.explanation.limitations,
    ];

    return searchableValues
      .filter((value): value is string => typeof value === "string")
      .join(" ")
      .toLowerCase()
      .includes(normalizedQuery);
  });
}

export function formatSeconds(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "Unavailable";
  return `${value.toFixed(3)}s`;
}

export function summarizeTraceReferences(
  trace: RuleTrace,
  evidenceIndex: Map<string, EvidenceRecord>,
) {
  return {
    inputs: trace.inputEvidenceIds.map((id) => ({ id, record: evidenceIndex.get(id) ?? null })),
    conflicts: trace.conflictingEvidenceIds.map((id) => ({
      id,
      record: evidenceIndex.get(id) ?? null,
    })),
  };
}
