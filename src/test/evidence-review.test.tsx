import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EvidenceReviewPanel } from "@/components/EvidenceReviewPanel";
import {
  buildChronologicalReviewTimeline,
  deriveEvidenceOverview,
  extractObservationDetails,
} from "@/lib/forensic/evidence-review";
import {
  EVIDENCE_SCHEMA_VERSION,
  EvidenceBundleSchema,
  type EvidenceBundle,
} from "@/lib/forensic/evidence-schema";
import { createFaceEvidenceBundle } from "@/lib/forensic/face-evidence-adapter";
import {
  FACE_SAMPLING_ENGINE_VERSION,
  FaceObservationSchema,
  type FaceObservation,
} from "@/lib/forensic/face-observation";
import { createFaceSamplingResult } from "@/lib/forensic/face-sampling";
import { analyzeAudioChannels } from "@/lib/forensic/audio-features";
import { createAudioEvidenceBundle } from "@/lib/forensic/audio-evidence-adapter";
import { createRppgEvidenceBundle } from "@/lib/forensic/rppg-evidence-adapter";
import { addConservativeFusionOutcome } from "@/lib/forensic/evidence-fusion";
import {
  RPPG_ACQUISITION_CONFIG_VERSION,
  RPPG_ACQUISITION_ENGINE_VERSION,
  RPPG_TARGET_RATE_HZ,
  aggregateRppgObservations,
  type RppgAcquisitionResult,
  type RppgChannelObservation,
} from "@/lib/forensic/rppg-observation";
import { createUnassessedRppgSpatialStability } from "@/lib/forensic/rppg-spatial-stability";
import { processRppgObservations } from "@/lib/forensic/rppg-processing";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeObs(
  seq: number,
  requestedSec: number,
  actualSec: number | null,
  status: FaceObservation["status"],
): FaceObservation {
  return FaceObservationSchema.parse({
    schemaVersion: FACE_SAMPLING_ENGINE_VERSION,
    observationId: `face-observation-${String(seq + 1).padStart(3, "0")}`,
    captureSequence: seq,
    requestedTimestampSec: requestedSec,
    actualTimestampSec: status === "INVALID_TIMESTAMP" ? null : actualSec,
    status,
    processorStatus:
      status === "PROCESSING_UNAVAILABLE"
        ? "UNAVAILABLE"
        : status === "CANCELLED"
          ? "CANCELLED"
          : status === "SAMPLING_FAILED"
            ? "FAILED"
            : "AVAILABLE",
    frameWidth: 640,
    frameHeight: 360,
    detectedFaceCount: status === "FACE_AVAILABLE" ? 1 : status === "MULTIPLE_FACES" ? 2 : 0,
    faces:
      status === "FACE_AVAILABLE"
        ? [
            {
              faceIndex: 0,
              xmin: 0.2,
              ymin: 0.15,
              xmax: 0.7,
              ymax: 0.85,
              landmarkCount: 478,
              landmarkCoverage: 1,
              geometricPlausibility: "AVAILABLE",
              faceSizeRatio: 0.35,
            },
          ]
        : status === "MULTIPLE_FACES"
          ? [
              {
                faceIndex: 0,
                xmin: 0.1,
                ymin: 0.2,
                xmax: 0.35,
                ymax: 0.7,
                landmarkCount: 478,
                landmarkCoverage: 1,
                geometricPlausibility: "AVAILABLE",
                faceSizeRatio: 0.125,
              },
              {
                faceIndex: 1,
                xmin: 0.55,
                ymin: 0.2,
                xmax: 0.8,
                ymax: 0.7,
                landmarkCount: 478,
                landmarkCoverage: 1,
                geometricPlausibility: "AVAILABLE",
                faceSizeRatio: 0.125,
              },
            ]
          : [],
    failureReason:
      status === "FACE_AVAILABLE" || status === "NO_FACE" || status === "MULTIPLE_FACES"
        ? null
        : `Simulated ${status}`,
  });
}

function activateTab(tabName: RegExp) {
  const tab = screen.getByRole("tab", { name: tabName });
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
}

describe("Evidence review helpers & EvidenceReviewPanel", () => {
  it("renders Evidence Review states in the supported languages", () => {
    const locales = [
      ["en", "Evidence Review & Explainability", "No evidence bundle loaded"],
      [
        "es",
        "Revisión de evidencias y explicabilidad",
        "No hay ningún paquete de evidencias cargado",
      ],
    ] as const;

    for (const [language, heading, emptyState] of locales) {
      const { unmount } = render(<EvidenceReviewPanel bundle={null} language={language} />);
      expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      expect(screen.getByText(emptyState)).toBeInTheDocument();
      unmount();
    }

    render(<EvidenceReviewPanel bundle={null} loading={true} language="es" />);
    expect(screen.getByText(/Creando el paquete estructurado/)).toBeInTheDocument();
  });

  it("offers the conservative fusion result in the localized branch filter", () => {
    const bundle = addConservativeFusionOutcome(
      createFaceEvidenceBundle(createFaceSamplingResult([], "UNAVAILABLE")),
    );
    render(<EvidenceReviewPanel bundle={bundle} language="es" />);

    fireEvent.click(screen.getByRole("combobox", { name: "Filtrar evidencias por rama" }));

    expect(
      screen.getByRole("option", {
        name: "Resultado de fusión conservadora (EVIDENCE_FUSION)",
      }),
    ).toBeInTheDocument();
  });

  it("localizes timestamped rPPG acquisition frame evidence in the inspector", () => {
    const observation: RppgChannelObservation = {
      captureSequence: 0,
      requestedTimestampSec: 1.1,
      actualTimestampSec: 1.15,
      redMean: null,
      greenMean: null,
      blueMean: null,
      usablePixelFraction: null,
      luminanceMean: null,
      saturationMean: null,
      clippedPixelFraction: null,
      roiKind: "FOREHEAD",
      valid: false,
      reason: "No usable candidate ROI was available.",
    };
    const acquisition: RppgAcquisitionResult = {
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "AVAILABLE",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations: [observation],
      quality: aggregateRppgObservations([observation], "AVAILABLE"),
      spatialStability: createUnassessedRppgSpatialStability("PROCESSING_UNAVAILABLE"),
      limitations: [],
    };
    const frameRecord = createRppgEvidenceBundle(acquisition).evidence.find(
      (record) => record.category === "rppg_acquisition_observation",
    );
    if (!frameRecord) throw new Error("Expected timestamped rPPG acquisition evidence.");
    const bundle = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [frameRecord],
      ruleTraces: [],
    });

    render(<EvidenceReviewPanel bundle={bundle} />);

    const englishDetail = screen.getByRole("article", {
      name: "Details for rppg-observation-0001",
    });
    expect(within(englishDetail).getByText("Requested timestamp")).toBeInTheDocument();
    expect(within(englishDetail).getByText("Actual source timestamp")).toBeInTheDocument();
    expect(within(englishDetail).getByText("ROI kind")).toBeInTheDocument();
    expect(
      within(englishDetail).getByText("Per-frame assessment / rejection reason"),
    ).toBeInTheDocument();
    expect(englishDetail).toHaveTextContent("1.100s");
    expect(englishDetail).toHaveTextContent("1.150s");
    expect(englishDetail).toHaveTextContent("FOREHEAD");
    expect(englishDetail).toHaveTextContent("No usable candidate ROI was available.");
    expect(within(englishDetail).getByRole("status")).toHaveTextContent(
      "Selected evidence rppg-observation-0001; status INSUFFICIENT_QUALITY",
    );
    cleanup();

    render(<EvidenceReviewPanel bundle={bundle} language="es" />);

    expect(screen.getAllByText(/Fotograma de adquisición rPPG/).length).toBeGreaterThan(0);
    const spanishDetail = screen.getByRole("article", {
      name: "Detalles de rppg-observation-0001",
    });
    expect(within(spanishDetail).getByText("Marca de tiempo solicitada")).toBeInTheDocument();
    expect(
      within(spanishDetail).getByText("Marca de tiempo real de la fuente"),
    ).toBeInTheDocument();
    expect(within(spanishDetail).getByText("Tipo de ROI")).toBeInTheDocument();
    expect(
      within(spanishDetail).getByText("Evaluación por fotograma / motivo de rechazo"),
    ).toBeInTheDocument();
    expect(spanishDetail).toHaveTextContent("No usable candidate ROI was available.");
    expect(screen.getAllByText(/No usable candidate ROI was available/).length).toBeGreaterThan(0);
  });

  it("renders empty, loading, and error states alongside the human-review boundary", () => {
    const { rerender } = render(<EvidenceReviewPanel bundle={null} />);

    expect(screen.getByText(/No evidence bundle loaded/i)).toBeInTheDocument();
    const boundary = screen.getByRole("note", { name: /Human review boundary/i });
    expect(
      within(boundary).getByText(/NO_FACE does not establish manipulation/i),
    ).toBeInTheDocument();
    expect(
      within(boundary).getByText(/Multiple faces do not establish impersonation/i),
    ).toBeInTheDocument();
    expect(
      within(boundary).getByText(/Missing landmarks do not establish suspicious activity/i),
    ).toBeInTheDocument();
    expect(
      within(boundary).getByText(/MeetShield does not verify identity or prove authenticity/i),
    ).toBeInTheDocument();

    rerender(<EvidenceReviewPanel bundle={null} loading={true} />);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");

    rerender(<EvidenceReviewPanel bundle={null} loading={false} error="Worker failed to boot." />);
    expect(screen.getByRole("alert")).toHaveTextContent(/Worker failed to boot\./i);
  });

  it("renders an empty valid bundle without describing zero records as unavailable", () => {
    const emptyBundle = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [],
      ruleTraces: [],
    });

    render(<EvidenceReviewPanel bundle={emptyBundle} />);

    expect(screen.getByText(/contains no records or rule traces to review/i)).toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByText(/All records in this bundle are marked/i)).not.toBeInTheDocument();
  });

  it("derives accurate overview counts, provenance, and observation details without fabricating missing values", () => {
    const sampling = createFaceSamplingResult(
      [
        makeObs(0, 0.5, 0.48, "FACE_AVAILABLE"),
        makeObs(1, 1.5, 1.5, "NO_FACE"),
        makeObs(2, 2.5, 2.51, "MULTIPLE_FACES"),
        makeObs(3, 3.5, 3.5, "LANDMARKS_UNAVAILABLE"),
        makeObs(4, 4.5, null, "INVALID_TIMESTAMP"),
      ],
      "AVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);
    const overview = deriveEvidenceOverview(bundle);

    expect(overview.totalRecords).toBe(12);
    expect(overview.pointObservationCount).toBe(5);
    expect(overview.qualityMetricCount).toBe(7);
    expect(overview.availableCount).toBe(2);
    expect(overview.unavailableCount).toBe(1);
    expect(overview.inconclusiveCount).toBe(1);
    expect(overview.insufficientQualityCount).toBe(8);
    expect(overview.abstainedTraceCount).toBe(1);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText(/5 point · 7 summary/i)).toBeInTheDocument();
    expect(screen.getAllByText(/google-mediapipe-face-landmarker/i).length).toBeGreaterThanOrEqual(
      2,
    );

    // First record selected by default: FACE_AVAILABLE with requested vs actual timestamps & bounding box
    const detail = screen.getByRole("article", { name: /Details for face-observation-001/i });
    expect(within(detail).getByText("0.500s")).toBeInTheDocument();
    expect(within(detail).getByText("0.480s")).toBeInTheDocument();
    expect(within(detail).getByText(/VIDEO · video-html-media-timeline/i)).toBeInTheDocument();
    expect(within(detail).getByText(/Origin: HTML_MEDIA_TIMELINE/i)).toBeInTheDocument();
    expect(within(detail).getByText(/Face #1: box \[0\.200, 0\.150\]/i)).toBeInTheDocument();
    expect(within(detail).getByText("100.0%", { selector: "dd" })).toBeInTheDocument();
    expect(detail).toHaveTextContent(/Uncertainty:\s*Not quantified/i);
    expect(
      within(detail).getByText(/No independent empirical uncertainty estimate/i),
    ).toBeInTheDocument();

    // Select LANDMARKS_UNAVAILABLE record and verify null/Unavailable (never 0)
    fireEvent.click(screen.getByRole("button", { name: /face-observation-004/i }));
    const unavailableDetail = screen.getByRole("article", {
      name: /Details for face-observation-004/i,
    });
    expect(within(unavailableDetail).getAllByText("Unavailable (null)").length).toBeGreaterThan(0);
    expect(
      within(unavailableDetail).getByText(/Simulated LANDMARKS_UNAVAILABLE/i),
    ).toBeInTheDocument();
  });

  it("orders chronological timeline by actual source timestamp, surfaces gaps, and isolates unplaced timestamps", () => {
    const obsA = makeObs(0, 2.5, 2.5, "FACE_AVAILABLE");
    const obsB = makeObs(1, 0.5, 0.45, "NO_FACE");
    const obsInvalid = makeObs(2, 1.5, null, "INVALID_TIMESTAMP");
    const sampling = createFaceSamplingResult([obsA, obsB, obsInvalid], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    const timeline = buildChronologicalReviewTimeline(bundle);
    expect(timeline.placed.map((item) => item.actualTimestampSec)).toEqual([0.45, 2.5]);
    expect(timeline.gaps).toHaveLength(1);
    expect(timeline.gaps[0]?.durationSec).toBe(2.05);
    expect(timeline.unplaced.map((item) => item.record.id)).toEqual(["face-observation-003"]);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);
    activateTab(/Chronological Timeline/i);
    const timelineList = screen.getByRole("list", {
      name: /Chronological observations by source clock/i,
    });
    const textContent = timelineList.textContent ?? "";
    expect(textContent.indexOf("0.450s")).toBeLessThan(textContent.indexOf("2.500s"));
    expect(
      within(timelineList).getByText(/Unsampled interval gap: \+2\.050s/i),
    ).toBeInTheDocument();

    const unplacedList = screen.getByRole("list", {
      name: /Unplaced observations without actual timestamp/i,
    });
    expect(within(unplacedList).getByText(/face-observation-003/i)).toBeInTheDocument();
    expect(within(unplacedList).getByText(/Actual: Unavailable \(null\)/i)).toBeInTheDocument();
  });

  it("keeps the inspector selection on the visible page and announces the result range", () => {
    const sampling = createFaceSamplingResult(
      [
        makeObs(0, 0.5, 0.48, "FACE_AVAILABLE"),
        makeObs(1, 1.5, 1.5, "NO_FACE"),
        makeObs(2, 2.5, 2.51, "MULTIPLE_FACES"),
        makeObs(3, 3.5, 3.5, "LANDMARKS_UNAVAILABLE"),
        makeObs(4, 4.5, null, "INVALID_TIMESTAMP"),
      ],
      "AVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    expect(screen.getByText("Showing 1–10 of 12; page 1 of 2")).toHaveAttribute("role", "status");
    const pagination = screen.getByRole("navigation", { name: "Evidence record pages" });
    const nextPage = within(pagination).getByRole("button", { name: "Next page" });
    fireEvent.click(nextPage);

    const nextPageFirstRecord = bundle.evidence[10];
    if (!nextPageFirstRecord) throw new Error("Expected an evidence record on page two.");
    expect(
      screen.getByRole("article", {
        name: `Details for ${nextPageFirstRecord.id}`,
      }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Evidence records list" })).getAllByRole("button")[0],
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Showing 11–12 of 12; page 2 of 2")).toHaveAttribute(
      "aria-live",
      "polite",
    );
    expect(nextPage).toBeDisabled();
  });

  it("searches reviewer metadata, resets inspector paging, and preserves empty/clear states", () => {
    const observations = Array.from({ length: 12 }, (_, sequence) =>
      makeObs(
        sequence,
        sequence + 0.5,
        sequence + 0.45,
        sequence === 10 ? "LANDMARKS_UNAVAILABLE" : "NO_FACE",
      ),
    );
    const sampling = createFaceSamplingResult(observations, "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    const pagination = screen.getByRole("navigation", { name: "Evidence record pages" });
    fireEvent.click(within(pagination).getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/page 2 of/)).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: "Search evidence records" });
    fireEvent.change(searchInput, { target: { value: "  simulated landmarks_unavailable  " } });
    expect(screen.getByText(/page 2 of/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Search evidence" }));

    expect(searchInput).toHaveValue("simulated landmarks_unavailable");
    expect(screen.getByText("Showing 1–1 of 1; page 1 of 1")).toHaveAttribute("role", "status");
    expect(
      screen.getByRole("article", { name: "Details for face-observation-011" }),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("list", { name: "Evidence records list" })).getAllByRole("button"),
    ).toHaveLength(1);

    fireEvent.change(searchInput, { target: { value: "no-matching-metadata" } });
    fireEvent.click(screen.getByRole("button", { name: "Search evidence" }));
    expect(screen.getByText("0 matching records")).toHaveAttribute("role", "status");
    expect(
      screen.getByText("No evidence records match your search and filters."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(searchInput).toHaveValue("");
    expect(screen.getByText(/Showing 1–10 of \d+; page 1 of/)).toBeInTheDocument();
    const firstRecord = bundle.evidence[0];
    if (!firstRecord) throw new Error("Expected an evidence record after clearing search.");
    expect(
      screen.getByRole("article", { name: `Details for ${firstRecord.id}` }),
    ).toBeInTheDocument();

    cleanup();
    render(<EvidenceReviewPanel bundle={bundle} language="es" />);
    expect(
      screen.getByRole("searchbox", { name: "Buscar registros de evidencias" }),
    ).toHaveAttribute("placeholder", "Buscar evidencias por ID, métrica o motivo de calidad");
    expect(screen.getByRole("button", { name: "Buscar evidencias" })).toBeInTheDocument();
  });

  it("identifies timeline actions by record and time and returns focus to the selected inspector", () => {
    const sampling = createFaceSamplingResult(
      [makeObs(0, 0.5, 0.45, "NO_FACE"), makeObs(1, 1.5, null, "INVALID_TIMESTAMP")],
      "AVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);

    const english = render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);
    activateTab(/Chronological Timeline/i);

    const inspectPlaced = screen.getByRole("button", {
      name: "Inspect evidence face-observation-001 at 0.450s",
    });
    expect(
      screen.getByRole("button", {
        name: "Inspect unplaced evidence face-observation-002; requested 1.500s; actual timestamp unavailable",
      }),
    ).toBeInTheDocument();
    fireEvent.click(inspectPlaced);

    const details = screen.getByRole("article", {
      name: "Details for face-observation-001",
    });
    expect(screen.getByRole("tab", { name: /Observation Inspector/ })).toHaveFocus();
    expect(details).not.toHaveAttribute("aria-live");
    english.unmount();

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} language="es" />);
    activateTab(/Cronología/i);
    expect(
      screen.getByRole("button", {
        name: "Inspeccionar evidencia face-observation-001 a las 0.450s",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Inspeccionar evidencia sin ubicar face-observation-002; tiempo solicitado 1.500s; marca de tiempo real no disponible",
      }),
    ).toBeInTheDocument();
  });

  it("locates the exact selected Inspector record in the timeline when timestamps are shared", () => {
    const sampling = createFaceSamplingResult(
      [makeObs(0, 0.5, 0.45, "NO_FACE"), makeObs(1, 1.5, 0.45, "NO_FACE")],
      "AVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);
    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    const inspectorList = screen.getByRole("list", { name: "Evidence records list" });
    fireEvent.click(within(inspectorList).getByRole("button", { name: /face-observation-002/ }));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Locate record face-observation-002 in timeline",
      }),
    );

    const timelineTab = screen.getByRole("tab", { name: /Chronological Timeline/i });
    expect(timelineTab).toHaveAttribute("aria-selected", "true");
    const timelineList = screen.getByRole("list", {
      name: "Chronological observations by source clock",
    });
    const exactTimelineAction = within(timelineList).getByRole("button", {
      name: "Inspect evidence face-observation-002 at 0.450s",
    });
    expect(exactTimelineAction).toHaveFocus();
    expect(exactTimelineAction).toHaveAttribute("aria-current", "true");
    expect(
      within(timelineList).getByRole("button", {
        name: "Inspect evidence face-observation-001 at 0.450s",
      }),
    ).not.toHaveAttribute("aria-current", "true");
    expect(within(timelineList).getByText("Selected in Inspector")).toBeInTheDocument();
    expect(
      within(timelineList).getAllByText(
        "Source clock: video-html-media-timeline; origin: HTML_MEDIA_TIMELINE",
      ).length,
    ).toBe(2);
    expect(
      screen.getByText(
        "Located face-observation-002 at 0.450s on independent source clock video-html-media-timeline.",
      ),
    ).toHaveAttribute("role", "status");

    fireEvent.click(exactTimelineAction);
    expect(screen.getByRole("tab", { name: /Observation Inspector/i })).toHaveFocus();
    expect(
      screen.getByRole("article", { name: "Details for face-observation-002" }),
    ).toBeInTheDocument();
  });

  it("navigates to another timeline page and clears only search when the return target is hidden", () => {
    const observations = Array.from({ length: 12 }, (_, sequence) =>
      makeObs(sequence, sequence + 0.5, sequence + 0.45, "NO_FACE"),
    );
    const sampling = createFaceSamplingResult(observations, "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);
    const timeline = buildChronologicalReviewTimeline(bundle);
    const pageTwoRecord = bundle.evidence.find((record) => record.id === "face-observation-011");
    const pageTwoTimelineIndex = timeline.placed.findIndex(
      (item) => item.record.id === "face-observation-011",
    );
    if (!pageTwoRecord) throw new Error("Expected the eleventh face observation.");
    expect(pageTwoTimelineIndex).toBeGreaterThanOrEqual(10);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Evidence record pages" })).getByRole(
        "button",
        { name: "Next page" },
      ),
    );
    expect(
      screen.getByRole("article", { name: "Details for face-observation-011" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Locate record face-observation-011 in timeline",
      }),
    );

    const timelinePages = screen.getByRole("navigation", { name: "Timeline pages" });
    expect(within(timelinePages).getByRole("status")).toHaveTextContent("page 2 of 2");
    const targetAction = screen.getByRole("button", {
      name: "Inspect evidence face-observation-011 at 10.450s",
    });
    expect(targetAction).toHaveFocus();
    fireEvent.click(targetAction);
    expect(
      screen.getByRole("article", { name: "Details for face-observation-011" }),
    ).toBeInTheDocument();

    const searchInput = screen.getByRole("searchbox", { name: "Search evidence records" });
    fireEvent.change(searchInput, { target: { value: "face-observation-001" } });
    fireEvent.click(screen.getByRole("button", { name: "Search evidence" }));
    expect(searchInput).toHaveValue("face-observation-001");
    activateTab(/Chronological Timeline/i);
    const returnTarget = screen.getByRole("button", {
      name: "Inspect evidence face-observation-012 at 11.450s",
    });
    fireEvent.click(returnTarget);

    expect(
      screen.getByRole("article", { name: "Details for face-observation-012" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search evidence records" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Filter evidence by branch" })).toHaveTextContent(
      "All branches",
    );
    expect(
      screen.getByText(
        "Opened evidence face-observation-012 in the Inspector; cleared incompatible filters: search filter.",
      ),
    ).toHaveAttribute("role", "status");
    expect(screen.getByText(/page 2 of/)).toBeInTheDocument();
  });

  it("locates null-timestamp records only in the unplaced timeline section", () => {
    const sampling = createFaceSamplingResult(
      [makeObs(0, 0.5, null, "INVALID_TIMESTAMP")],
      "AVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);
    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Locate record face-observation-001 in timeline",
      }),
    );

    const unplacedList = screen.getByRole("list", {
      name: "Unplaced observations without actual timestamp",
    });
    const unplacedAction = within(unplacedList).getByRole("button", {
      name: "Inspect unplaced evidence face-observation-001; requested 0.500s; actual timestamp unavailable",
    });
    expect(unplacedAction).toHaveFocus();
    expect(unplacedAction).toHaveAttribute("aria-current", "true");
    expect(within(unplacedList).getByText(/Actual: Unavailable \(null\)/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        "Located face-observation-001 among unplaced observations; actual timestamp unavailable, no timeline position inferred.",
      ),
    ).toHaveAttribute("role", "status");
    expect(
      screen.queryByRole("list", { name: "Chronological observations by source clock" }),
    ).toBeNull();

    fireEvent.click(unplacedAction);
    const details = screen.getByRole("article", { name: "Details for face-observation-001" });
    expect(within(details).getAllByText("Unavailable (null)").length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: /Observation Inspector/i })).toHaveFocus();
  });

  it("explains when a selected evidence record has no chronological timeline entry", () => {
    const sampling = createFaceSamplingResult([makeObs(0, 0.5, 0.45, "NO_FACE")], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);
    const timeline = buildChronologicalReviewTimeline(bundle);
    const timelineIds = new Set(
      [...timeline.placed, ...timeline.unplaced].map((item) => item.record.id),
    );
    const nonTimelineRecord = bundle.evidence.find((record) => !timelineIds.has(record.id));
    if (!nonTimelineRecord)
      throw new Error("Expected an aggregate record outside the observation timeline.");

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);
    const searchInput = screen.getByRole("searchbox", { name: "Search evidence records" });
    fireEvent.change(searchInput, { target: { value: nonTimelineRecord.id } });
    fireEvent.click(screen.getByRole("button", { name: "Search evidence" }));
    expect(
      screen.getByRole("article", {
        name: `Details for ${nonTimelineRecord.id}`,
      }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", {
        name: `Locate record ${nonTimelineRecord.id} in timeline`,
      }),
    );

    const message =
      nonTimelineRecord.sourceInterval === null
        ? `No timeline entry for ${nonTimelineRecord.id}: a verified actual source interval is unavailable, so no position can be established.`
        : `No timeline entry for ${nonTimelineRecord.id}: this evidence record is not included among chronological observations.`;
    expect(screen.getByText(message)).toHaveAttribute("role", "status");
    expect(screen.getByRole("tab", { name: /Chronological Timeline/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByRole("tab", { name: /Chronological Timeline/i })).toHaveFocus();
    expect(searchInput).toHaveValue(nonTimelineRecord.id);
  });

  it("displays rule traces, abstention reasons, conflict references, and jumps to referenced records", () => {
    const sampling = createFaceSamplingResult(
      [makeObs(0, 0.5, 0.5, "FACE_AVAILABLE"), makeObs(1, 1.5, 1.5, "NO_FACE")],
      "AVAILABLE",
    );
    const baseBundle = createFaceEvidenceBundle(sampling);
    const bundleWithConflict: EvidenceBundle = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: baseBundle.evidence,
      ruleTraces: [
        ...baseBundle.ruleTraces,
        {
          schemaVersion: EVIDENCE_SCHEMA_VERSION,
          id: "trace-conflict-demo",
          ruleId: "cross-window-consistency",
          ruleVersion: "1",
          inputEvidenceIds: ["face-observation-001", "face-observation-002"],
          conditions: [
            {
              id: "face-presence-match",
              description: "Adjacent windows disagree on face presence.",
              evaluation: "UNKNOWN",
              evidenceIds: ["face-observation-001", "face-observation-002"],
            },
          ],
          outcome: "CONFLICTING",
          explanation: "Sampled frames show differing face presence without a forced verdict.",
          abstentionReasons: [],
          conflictingEvidenceIds: ["face-observation-001", "face-observation-002"],
        },
      ],
    });

    render(<EvidenceReviewPanel bundle={bundleWithConflict} faceSampling={sampling} />);
    activateTab(/Rule Traces & Explainability/i);

    expect(screen.getByText(/Abstention rationale/i)).toBeInTheDocument();
    expect(screen.getByText(/Conflicting evidence references \(2\)/i)).toBeInTheDocument();

    const conflictButtons = screen.getAllByRole("button", { name: "face-observation-002" });
    fireEvent.click(conflictButtons[0]!);

    expect(
      screen.getByRole("article", { name: /Details for face-observation-002/i }),
    ).toBeInTheDocument();
  });

  it("handles long evidence bundles with pagination and status filtering", () => {
    const manyObservations = Array.from({ length: 35 }, (_, idx) =>
      makeObs(idx, idx + 0.5, idx + 0.5, idx % 5 === 0 ? "NO_FACE" : "FACE_AVAILABLE"),
    );
    const sampling = createFaceSamplingResult(manyObservations, "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);

    expect(screen.getByText(/Showing 1–10 of 42/i)).toBeInTheDocument();
    const resultAnnouncement = screen.getByText(/Showing 1–10 of 42/i).closest('[role="status"]');
    expect(resultAnnouncement).not.toBeNull();
    expect(screen.getByText(/Page 1 \/ 5/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText(/Showing 11–20 of 42/i)).toBeInTheDocument();
    expect(screen.getByText(/Page 2 \/ 5/i)).toBeInTheDocument();
  });

  it("reviews long audio evidence without rendering an unbounded timeline", async () => {
    const audio = await analyzeAudioChannels([new Float32Array(2_000).fill(0.1)], 16_000);
    const baseBundle = createAudioEvidenceBundle(audio);
    expect(buildChronologicalReviewTimeline(baseBundle).gaps).toEqual([]);
    const sourceFrames = baseBundle.evidence.filter((record) => record.branch === "AUDIO_SIGNAL");
    const template = sourceFrames[0];
    if (!template?.sourceInterval) throw new Error("Expected timestamped synthetic audio frames.");

    const additionalFrames = Array.from({ length: 25 }, (_, index) => {
      const startSec = (index + sourceFrames.length) * 0.01;
      return {
        ...template,
        id: `audio-frame-long-${index + 1}`,
        sourceInterval: {
          ...template.sourceInterval,
          startSec,
          endSec: startSec + 0.025,
          requestedStartSec: startSec,
          requestedEndSec: startSec + 0.025,
        },
        preprocessing: {
          ...template.preprocessing,
          configuration: {
            ...template.preprocessing.configuration,
            frameIndex: index + sourceFrames.length,
          },
        },
      };
    });

    const bundle = EvidenceBundleSchema.parse({
      ...baseBundle,
      evidence: [...baseBundle.evidence, ...additionalFrames],
    });

    render(<EvidenceReviewPanel bundle={bundle} />);
    expect(
      screen.getByText("Decoded-buffer-relative time (source offset unknown)"),
    ).toBeInTheDocument();
    const inspectorList = screen.getByRole("list", { name: "Evidence records list" });
    expect(within(inspectorList).getAllByRole("listitem")).toHaveLength(10);

    activateTab(/Chronological Timeline/i);
    const timelineList = screen.getByRole("list", {
      name: "Chronological observations by source clock",
    });
    expect(within(timelineList).getAllByRole("listitem")).toHaveLength(10);
    expect(within(timelineList).getAllByText(/Buffer-relative:/i).length).toBeGreaterThan(0);
    const timelinePagination = screen.getByRole("navigation", { name: "Timeline pages" });
    const timelinePageStatus = within(timelinePagination).getByRole("status");
    expect(timelinePageStatus).toHaveTextContent(
      /Showing 1–10 of \d+ timeline observations; page 1 of 4/,
    );

    fireEvent.click(within(timelinePagination).getByRole("button", { name: "Next page" }));
    expect(timelinePageStatus).toHaveTextContent(
      /Showing 11–20 of \d+ timeline observations; page 2 of 4/,
    );
    expect(within(timelineList).getAllByRole("listitem")).toHaveLength(10);
  });

  it("keeps audio and video clocks separate in a combined chronological timeline", async () => {
    const audio = createAudioEvidenceBundle(
      await analyzeAudioChannels([new Float32Array(3_200).fill(0.1)], 16_000),
    );
    const faceSampling = createFaceSamplingResult([makeObs(0, 0.5, 0.5, "NO_FACE")], "AVAILABLE");
    const face = createFaceEvidenceBundle(faceSampling);
    const bundle = EvidenceBundleSchema.parse({
      schemaVersion: EVIDENCE_SCHEMA_VERSION,
      evidence: [...audio.evidence, ...face.evidence],
      ruleTraces: [...audio.ruleTraces, ...face.ruleTraces],
    });

    const timeline = buildChronologicalReviewTimeline(bundle);
    const firstVideoObservation = timeline.placed.find(
      (item) => item.sourceClockId === "video-html-media-timeline",
    );

    expect(
      timeline.placed.some((item) => item.sourceClockId === "audio-decoded-buffer-relative"),
    ).toBe(true);
    expect(firstVideoObservation?.gapFromPreviousSec).toBeNull();
    expect(timeline.gaps.some((gap) => gap.fromSec < 0.2 && gap.toSec > 0.2)).toBe(false);

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={faceSampling} />);
    activateTab(/Chronological Timeline/i);
    const videoIndex = timeline.placed.findIndex(
      (item) => item.sourceClockId === "video-html-media-timeline",
    );
    if (videoIndex < 0) throw new Error("Expected a video-clock observation in the timeline.");
    const timelinePagination = screen.getByRole("navigation", { name: "Timeline pages" });
    for (let pageIndex = 0; pageIndex < Math.floor(videoIndex / 10); pageIndex += 1) {
      fireEvent.click(within(timelinePagination).getByRole("button", { name: "Next page" }));
    }
    const timelineList = screen.getByRole("list", {
      name: "Chronological observations by source clock",
    });
    expect(
      within(timelineList).getAllByText(
        "Source clock: audio-decoded-buffer-relative; origin: UNSPECIFIED",
      ).length,
    ).toBeGreaterThan(0);
    expect(
      within(timelineList).getByText(
        "Source clock: video-html-media-timeline; origin: HTML_MEDIA_TIMELINE",
      ),
    ).toBeInTheDocument();
  });

  it("never exposes bounding boxes when record is UNAVAILABLE and supports metadata-only JSON export", () => {
    const sampling = createFaceSamplingResult(
      [makeObs(0, 0.5, null, "PROCESSING_UNAVAILABLE")],
      "UNAVAILABLE",
    );
    const bundle = createFaceEvidenceBundle(sampling);
    const details = extractObservationDetails(bundle.evidence[0]!, sampling);
    expect(details.boundingBoxes).toEqual([]);
    expect(details.faceCount).toBeNull();

    const createObjectURL = vi.fn(() => "blob:evidence-json");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(<EvidenceReviewPanel bundle={bundle} faceSampling={sampling} />);
    expect(screen.getByText(/All records in this bundle are marked/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Export metadata JSON/i }));
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(clickSpy).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:evidence-json");
    vi.unstubAllGlobals();
  });

  it("renders rPPG acquisition status, quality and an actual RGB trace with empty-state support", () => {
    const observations: RppgChannelObservation[] = [
      {
        captureSequence: 0,
        requestedTimestampSec: 0,
        actualTimestampSec: 0,
        redMean: 140,
        greenMean: 120,
        blueMean: 110,
        usablePixelFraction: 0.8,
        luminanceMean: 125,
        saturationMean: 0.2,
        clippedPixelFraction: 0.01,
        roiKind: "FOREHEAD",
        valid: true,
        reason: null,
      },
      {
        captureSequence: 1,
        requestedTimestampSec: 0.2,
        actualTimestampSec: 0.2,
        redMean: 142,
        greenMean: 119,
        blueMean: 109,
        usablePixelFraction: 0.82,
        luminanceMean: 124,
        saturationMean: 0.21,
        clippedPixelFraction: 0.01,
        roiKind: "CHEEK",
        valid: true,
        reason: null,
      },
      ...Array.from({ length: 27 }, (_, index): RppgChannelObservation => {
        const captureSequence = index + 2;
        const timestamp = captureSequence / 10;
        return {
          captureSequence,
          requestedTimestampSec: timestamp,
          actualTimestampSec: index === 0 ? null : timestamp,
          redMean: null,
          greenMean: null,
          blueMean: null,
          usablePixelFraction: null,
          luminanceMean: null,
          saturationMean: null,
          clippedPixelFraction: null,
          roiKind: "FOREHEAD",
          valid: false,
          reason: index === 0 ? null : `No face detected in capture ${captureSequence}.`,
        };
      }),
    ];
    const rppgAcquisition: RppgAcquisitionResult = {
      engineVersion: RPPG_ACQUISITION_ENGINE_VERSION,
      configVersion: RPPG_ACQUISITION_CONFIG_VERSION,
      processorStatus: "AVAILABLE",
      targetRateHz: RPPG_TARGET_RATE_HZ,
      observations,
      quality: aggregateRppgObservations(observations, "AVAILABLE"),
      spatialStability: createUnassessedRppgSpatialStability(
        "INSUFFICIENT_QUALITY",
        observations.length,
      ),
      limitations: ["Experimental acquisition only."],
    };
    const sampling = createFaceSamplingResult([makeObs(0, 0, 0, "NO_FACE")], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    const english = render(
      <EvidenceReviewPanel
        bundle={bundle}
        faceSampling={sampling}
        rppgAcquisition={rppgAcquisition}
      />,
    );

    expect(screen.getByText("rPPG acquisition")).toBeInTheDocument();
    expect(screen.getByText("Spatial ROI stability")).toBeInTheDocument();
    expect(
      screen.getByText("Normalized face-box geometry; no motion-cause or identity inference"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Experimental optical acquisition; no physiological estimate"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", {
        name: "Time-series of acquired red, green, and blue facial ROI channel means",
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByText("Acquisition frame audit: 27 rejected of 29 frames"));
    const auditTable = screen.getByRole("table", { name: "Rejected frame observations" });
    expect(within(auditTable).getAllByRole("row")).toHaveLength(26);
    expect(within(auditTable).getByRole("cell", { name: "Unavailable" })).toBeInTheDocument();
    expect(within(auditTable).getByText("No rejection reason was recorded.")).toBeInTheDocument();
    const auditScrollRegion = screen.getByRole("region", {
      name: "Rejected frame table scroll area",
    });
    expect(auditScrollRegion).toHaveAttribute("tabindex", "0");
    const auditPagination = screen.getByRole("navigation", { name: "Rejected frame pages" });
    const auditDetails = auditTable.closest("details");
    if (!auditDetails) throw new Error("The rejected frame table is not inside its disclosure.");
    fireEvent.click(within(auditPagination).getByRole("button", { name: "Next page" }));
    expect(within(auditTable).getAllByRole("row")).toHaveLength(3);
    expect(within(auditTable).getByText("No face detected in capture 28.")).toBeInTheDocument();
    expect(within(auditPagination).getByRole("status")).toHaveTextContent(
      "Showing 26–27 of 27 rejected frames; page 2 of 2",
    );
    english.unmount();

    render(
      <EvidenceReviewPanel
        bundle={bundle}
        faceSampling={sampling}
        rppgAcquisition={rppgAcquisition}
        language="es"
      />,
    );
    expect(screen.getByText("Estabilidad espacial de la ROI")).toBeInTheDocument();
    fireEvent.click(
      screen.getByText("Auditoría de fotogramas de adquisición: 27 rechazados de 29 fotogramas"),
    );
    expect(
      screen.getByRole("table", { name: "Observaciones de fotogramas rechazados" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Geometría normalizada del recuadro facial; no se infieren causas de movimiento ni identidad",
      ),
    ).toBeInTheDocument();
    cleanup();

    render(
      <EvidenceReviewPanel
        bundle={bundle}
        faceSampling={sampling}
        rppgAcquisition={{
          ...rppgAcquisition,
          observations: [],
          quality: aggregateRppgObservations([], "UNAVAILABLE"),
          spatialStability: createUnassessedRppgSpatialStability("PROCESSING_UNAVAILABLE"),
        }}
      />,
    );
    expect(
      screen.getByText("No valid optical channel observations are available for visualization."),
    ).toBeInTheDocument();
  });

  it("renders processed optical trace and spectrum without physiological estimates", () => {
    const observations: RppgChannelObservation[] = Array.from({ length: 121 }, (_, index) => {
      const timestamp = index / 10;
      const phase = 2 * Math.PI * timestamp;
      return {
        captureSequence: index,
        requestedTimestampSec: timestamp,
        actualTimestampSec: timestamp,
        redMean: 120,
        greenMean: 120 + 2 * Math.sin(phase),
        blueMean: 120,
        usablePixelFraction: 0.8,
        luminanceMean: 120,
        saturationMean: 0.2,
        clippedPixelFraction: 0.01,
        roiKind: "FOREHEAD",
        valid: true,
        reason: null,
      };
    });
    const processing = processRppgObservations({
      observations,
      processorStatus: "AVAILABLE",
    });
    const sampling = createFaceSamplingResult([makeObs(0, 0, 0, "NO_FACE")], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    render(<EvidenceReviewPanel bundle={bundle} rppgProcessing={processing} />);

    expect(screen.getByText("rPPG signal processing")).toBeInTheDocument();
    expect(
      screen.getByText("Experimental spectrum; no BPM or physiological estimate"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Processed rPPG optical signal trace" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Experimental rPPG frequency-domain spectrum" }),
    ).toBeInTheDocument();
  });

  it("localizes newly added rPPG quality disclosures in Spanish", () => {
    const observations: RppgChannelObservation[] = Array.from({ length: 121 }, (_, index) => {
      const timestamp = index / 10;
      return {
        captureSequence: index,
        requestedTimestampSec: timestamp,
        actualTimestampSec: timestamp,
        redMean: 120,
        greenMean: 120 + 2 * Math.sin(2 * Math.PI * timestamp),
        blueMean: 120,
        usablePixelFraction: 0.8,
        luminanceMean: 120,
        saturationMean: 0.2,
        clippedPixelFraction: 0.01,
        roiKind: "FOREHEAD",
        valid: true,
        reason: null,
      };
    });
    const processing = processRppgObservations({
      observations,
      processorStatus: "AVAILABLE",
    });
    const sampling = createFaceSamplingResult([makeObs(0, 0, 0, "NO_FACE")], "AVAILABLE");
    const bundle = createFaceEvidenceBundle(sampling);

    render(<EvidenceReviewPanel bundle={bundle} rppgProcessing={processing} language="es" />);

    expect(screen.getByText("Procesamiento de señal rPPG")).toBeInTheDocument();
    expect(screen.getByText("Integridad de brechas de interpolación")).toBeInTheDocument();
    expect(screen.getByText("Estabilidad de iluminación")).toBeInTheDocument();
    expect(screen.getByText("Evaluación del movimiento")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "Traza procesada de la señal óptica rPPG" }),
    ).toBeInTheDocument();
  });
});
