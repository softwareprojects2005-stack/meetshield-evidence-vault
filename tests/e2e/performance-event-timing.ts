export const eventTimingThresholdMs = 16;

export type EventTimingEntrySnapshot = {
  name: string;
  startTime: number;
  duration: number;
  processingStart: number;
  processingEnd: number;
  interactionId: number;
};

export type InteractionTimingGroup = {
  interactionId: number;
  eventCount: number;
  eventNames: string[];
  startTimeMs: number;
  maxEventDurationMs: number;
};

export type EventTimingWindow = {
  apiSupported: boolean;
  observerEnabled: boolean;
  durationThresholdMs: number | null;
  observerError: string | null;
  entries: EventTimingEntrySnapshot[];
};

export type EventTimingMeasurement = EventTimingWindow & {
  validEntryCount: number;
  invalidEntryCount: number;
  interactionGroups: InteractionTimingGroup[];
  status:
    | "unsupported"
    | "observer-unavailable"
    | "invalid-event-entries"
    | "no-events-at-threshold"
    | "events-without-interaction-id"
    | "laboratory-interaction-groups";
};

export function buildEventTimingMeasurement(window: EventTimingWindow): EventTimingMeasurement {
  const entries = window.entries.filter(isValidEventTimingEntry);
  const invalidEntryCount = window.entries.length - entries.length;
  const interactionGroups = groupEventTimingEntries(entries);
  let status: EventTimingMeasurement["status"];

  if (!window.apiSupported) {
    status = "unsupported";
  } else if (!window.observerEnabled) {
    status = "observer-unavailable";
  } else if (entries.length === 0 && invalidEntryCount > 0) {
    status = "invalid-event-entries";
  } else if (entries.length === 0) {
    status = "no-events-at-threshold";
  } else if (interactionGroups.length === 0) {
    status = "events-without-interaction-id";
  } else {
    status = "laboratory-interaction-groups";
  }

  return {
    ...window,
    entries,
    validEntryCount: entries.length,
    invalidEntryCount,
    interactionGroups,
    status,
  };
}

export function groupEventTimingEntries(
  entries: readonly EventTimingEntrySnapshot[],
): InteractionTimingGroup[] {
  const grouped = new Map<number, EventTimingEntrySnapshot[]>();

  for (const entry of entries) {
    if (!isValidEventTimingEntry(entry) || entry.interactionId <= 0) continue;
    const group = grouped.get(entry.interactionId) ?? [];
    group.push(entry);
    grouped.set(entry.interactionId, group);
  }

  return [...grouped.entries()]
    .map(([interactionId, interactionEntries]) => ({
      interactionId,
      eventCount: interactionEntries.length,
      eventNames: [...new Set(interactionEntries.map((entry) => entry.name))].sort(),
      startTimeMs: round(Math.min(...interactionEntries.map((entry) => entry.startTime))),
      maxEventDurationMs: round(Math.max(...interactionEntries.map((entry) => entry.duration))),
    }))
    .sort((left, right) => left.interactionId - right.interactionId);
}

function isValidEventTimingEntry(entry: EventTimingEntrySnapshot): boolean {
  return (
    typeof entry.name === "string" &&
    entry.name.length > 0 &&
    Number.isFinite(entry.startTime) &&
    entry.startTime >= 0 &&
    Number.isFinite(entry.duration) &&
    entry.duration >= 0 &&
    Number.isFinite(entry.processingStart) &&
    entry.processingStart >= entry.startTime &&
    Number.isFinite(entry.processingEnd) &&
    entry.processingEnd >= entry.processingStart &&
    Number.isSafeInteger(entry.interactionId) &&
    entry.interactionId >= 0
  );
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
