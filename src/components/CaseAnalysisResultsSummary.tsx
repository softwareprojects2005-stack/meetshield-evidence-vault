import { AlertTriangle, AudioLines, ScanFace, ShieldCheck, Waves } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { Badge } from "@/components/ui/badge";
import type { EvidenceBundle } from "@/lib/forensic/evidence-schema";
import type { ForensicAnalysisReport } from "@/lib/forensic-engine";
import type { FaceSamplingResult } from "@/lib/forensic/face-observation";
import type { RppgAcquisitionResult } from "@/lib/forensic/rppg-observation";
import type { RppgProcessingResult } from "@/lib/forensic/rppg-processing";
import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

type Props = {
  report: ForensicAnalysisReport;
  evidenceBundle: EvidenceBundle | null;
  faceSampling: FaceSamplingResult | null;
  rppgAcquisition: RppgAcquisitionResult | null;
  rppgProcessing: RppgProcessingResult | null;
  language: SupportedLanguage;
};

function statusCount(bundle: EvidenceBundle | null, status: string): number {
  return bundle?.evidence.filter((record) => record.status === status).length ?? 0;
}

export function CaseAnalysisResultsSummary({
  report,
  evidenceBundle,
  faceSampling,
  rppgAcquisition,
  rppgProcessing,
  language,
}: Props) {
  const text = (key: WorkspaceCopyKey, values?: Record<string, string | number>) =>
    workspaceText(language, key, values);
  const evidenceCount = evidenceBundle?.evidence.length ?? 0;
  const availableCount = statusCount(evidenceBundle, "AVAILABLE");
  const insufficientCount = statusCount(evidenceBundle, "INSUFFICIENT_QUALITY");
  const unavailableCount = statusCount(evidenceBundle, "UNAVAILABLE");
  const inconclusiveCount = statusCount(evidenceBundle, "INCONCLUSIVE");
  const faceCoverage = faceSampling?.quality.faceVisibleSampleFraction;
  const audioAvailable = report.mediaSpecs.hasAudio;
  const rppgStatus = rppgProcessing?.status ?? rppgAcquisition?.quality.status ?? "UNAVAILABLE";
  const spectrumData =
    rppgProcessing?.spectrum.map((bin) => ({
      frequencyHz: bin.frequencyHz,
      power: bin.power,
    })) ?? [];

  const timelineData = report.timeline.map((event) => ({
    sampleIndex: event.sampleIndex,
    audio: event.audioEnergy,
    video: event.frameChange,
  }));

  return (
    <section
      className="space-y-5 rounded-xl border border-primary/25 bg-card p-5 sm:p-6"
      aria-labelledby="analysis-results-summary-heading"
    >
      <div className="flex flex-col justify-between gap-3 border-b border-border pb-4 sm:flex-row sm:items-start">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-widest text-primary">
            {text("Graphical case results")}
          </p>
          <h3 id="analysis-results-summary-heading" className="mt-1 text-xl font-semibold">
            {text("Case analysis summary")}
          </h3>
        </div>
        <Badge
          variant="outline"
          className="w-fit border-chart-2/40 bg-chart-2/10 font-mono text-[11px] uppercase text-chart-2"
        >
          {text("INCONCLUSIVE")}
        </Badge>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <ScanFace className="size-4 text-primary" aria-hidden="true" />
            {text("Video and face evidence")}
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold">
            {faceCoverage === null || faceCoverage === undefined
              ? text("Unavailable")
              : `${(faceCoverage * 100).toFixed(1)}%`}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {faceSampling
              ? text("Visible-face sample fraction. Geometry is technical, not identity evidence.")
              : text("Face evidence was not produced for this analysis.")}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <AudioLines className="size-4 text-primary" aria-hidden="true" />
            {text("Audio evidence")}
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold">
            {audioAvailable
              ? report.quality.audio.durationSec === null
                ? text("Unavailable")
                : `${report.quality.audio.durationSec.toFixed(2)} s`
              : text("Unavailable")}
          </p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {text("Decoded-buffer-relative audio evidence. No container source clock is inferred.")}
          </p>
        </div>
        <div className="rounded-lg border border-border bg-muted/20 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Waves className="size-4 text-primary" aria-hidden="true" />
            {text("rPPG evidence")}
          </div>
          <p className="mt-2 font-mono text-2xl font-semibold">{rppgStatus.replaceAll("_", " ")}</p>
          <p className="mt-1 text-xs leading-5 text-muted-foreground">
            {text("Experimental optical processing only. No physiological estimate is claimed.")}
          </p>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="min-w-0 rounded-lg border border-border p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold">{text("Normalized evidence timeline")}</h4>
              <p className="mt-1 text-xs text-muted-foreground">
                {text("Normalized window indices. Video and audio clocks remain separate.")}
              </p>
            </div>
            <ShieldCheck className="size-4 text-primary" aria-hidden="true" />
          </div>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timelineData} margin={{ top: 8, right: 10, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                <XAxis
                  dataKey="sampleIndex"
                  tickFormatter={(value) => `W${value}`}
                  tick={{ fontSize: 10 }}
                />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "var(--popover)",
                    borderColor: "var(--border)",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="audio"
                  name={text("Audio energy")}
                  stroke="var(--chart-1)"
                  fill="var(--chart-1)"
                  fillOpacity={0.16}
                />
                <Area
                  type="monotone"
                  dataKey="video"
                  name={text("Video frame change")}
                  stroke="var(--chart-4)"
                  fill="var(--chart-4)"
                  fillOpacity={0.08}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <table className="mt-3 w-full border-collapse text-left text-xs">
            <caption className="sr-only">{text("Normalized evidence timeline table")}</caption>
            <thead>
              <tr className="border-b border-border text-muted-foreground">
                <th className="py-2 pr-2">{text("Window")}</th>
                <th className="py-2 pr-2">{text("Audio")}</th>
                <th className="py-2">{text("Video change")}</th>
              </tr>
            </thead>
            <tbody>
              {report.timeline.slice(0, 14).map((event) => (
                <tr key={event.id} className="border-b border-border/60 last:border-0">
                  <td className="py-2 pr-2 font-mono">W{event.sampleIndex}</td>
                  <td className="py-2 pr-2">{event.audioEnergy ?? text("Unavailable")}</td>
                  <td className="py-2">{event.frameChange ?? text("Unavailable")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="min-w-0 rounded-lg border border-border p-4">
          <div className="mb-3">
            <h4 className="text-sm font-semibold">{text("rPPG engineering spectrum")}</h4>
            <p className="mt-1 text-xs text-muted-foreground">
              {text("No physiological estimate or authenticity verdict is inferred.")}
            </p>
          </div>
          {spectrumData.length > 0 ? (
            <>
              <div className="h-52 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart
                    data={spectrumData}
                    margin={{ top: 8, right: 10, left: -18, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" opacity={0.18} />
                    <XAxis
                      dataKey="frequencyHz"
                      tickFormatter={(value) => Number(value).toFixed(1)}
                      tick={{ fontSize: 10 }}
                    />
                    <YAxis tick={{ fontSize: 10 }} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "var(--popover)",
                        borderColor: "var(--border)",
                        borderRadius: "8px",
                        fontSize: "12px",
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="power"
                      name={text("Engineering spectral power")}
                      stroke="var(--chart-2)"
                      dot={false}
                      strokeWidth={2}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                {text("Spectrum source:")} {rppgProcessing?.engineVersion ?? text("Unavailable")}
              </p>
            </>
          ) : (
            <div
              role="status"
              className="flex min-h-52 flex-col items-center justify-center rounded-md border border-dashed border-border text-center"
            >
              <AlertTriangle className="size-5 text-chart-2" aria-hidden="true" />
              <p className="mt-2 text-sm font-medium">{text("Spectrum unavailable")}</p>
              <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                {text(
                  "Insufficient quality or no supported experimental rPPG signal was produced.",
                )}
              </p>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-border px-3 py-2 text-xs">
          <span className="text-muted-foreground">{text("Evidence records")}</span>
          <strong className="mt-1 block font-mono text-base">{evidenceCount}</strong>
        </div>
        <div className="rounded-lg border border-border px-3 py-2 text-xs">
          <span className="text-muted-foreground">{text("Available")}</span>
          <strong className="mt-1 block font-mono text-base text-chart-1">{availableCount}</strong>
        </div>
        <div className="rounded-lg border border-border px-3 py-2 text-xs">
          <span className="text-muted-foreground">{text("Insufficient or inconclusive")}</span>
          <strong className="mt-1 block font-mono text-base text-chart-2">
            {insufficientCount + inconclusiveCount}
          </strong>
        </div>
        <div className="rounded-lg border border-border px-3 py-2 text-xs">
          <span className="text-muted-foreground">{text("Unavailable")}</span>
          <strong className="mt-1 block font-mono text-base text-muted-foreground">
            {unavailableCount}
          </strong>
        </div>
      </div>

      <div className="rounded-lg border border-chart-2/35 bg-chart-2/10 p-4 text-xs leading-5">
        <p className="flex items-start gap-2 font-semibold">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-chart-2" aria-hidden="true" />
          {text("Why this remains inconclusive")}
        </p>
        <p className="mt-2 text-muted-foreground">
          {text(
            "The summary shows only produced measurements and quality outcomes. Missing or insufficient evidence is not negative evidence, and no AV offset or physiological result is inferred.",
          )}
        </p>
      </div>
    </section>
  );
}
