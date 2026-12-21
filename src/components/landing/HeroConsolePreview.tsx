import { memo, useState } from "react";
import { Activity, CheckCircle2, FileCheck2, Lock, ShieldCheck, Waves } from "lucide-react";
import type { SupportedLanguage } from "@/lib/preferences";
import { workspaceText, type WorkspaceCopyKey } from "@/lib/workspace-copy";

type PreviewTab = "forensics" | "retention" | "disposition";

export const HeroConsolePreview = memo(function HeroConsolePreview({
  language = "en",
}: {
  language?: SupportedLanguage;
}) {
  const [activeTab, setActiveTab] = useState<PreviewTab>("forensics");
  const text = (key: WorkspaceCopyKey) => workspaceText(language, key);

  return (
    <div className="relative rounded-xl border border-border bg-card/95 shadow-2xl shadow-primary/5 backdrop-blur">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-destructive/70" aria-hidden="true" />
          <span className="size-2.5 rounded-full bg-chart-2/80" aria-hidden="true" />
          <span className="size-2.5 rounded-full bg-chart-1" aria-hidden="true" />
          <span className="ml-2 font-mono text-[11px] text-muted-foreground">
            CASE MS-8F42A19C · EXECUTIVE WIRE AUTH
          </span>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full border border-chart-1/30 bg-chart-1/10 px-2.5 py-0.5 font-mono text-[10px] uppercase text-chart-1">
          <Lock className="size-3" aria-hidden="true" /> {text("Illustrative preview")}
        </span>
      </div>

      <div
        className="flex border-b border-border bg-muted/30 px-3 pt-2"
        role="tablist"
        aria-label={text("Console preview tabs")}
      >
        {[
          { id: "forensics" as const, label: text("Forensic signals") },
          { id: "retention" as const, label: text("Retention vault") },
          { id: "disposition" as const, label: text("Review decision") },
        ].map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-3 pb-2.5 pt-1 text-xs font-medium transition-colors ${
                active
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      <div className="p-5">
        {activeTab === "forensics" && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-3">
              <div className="rounded-lg border border-border bg-background/70 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Mean luminance")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-chart-1 tabular-nums">
                  124.3
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">{text("Sampled pixels")}</p>
              </div>
              <div className="rounded-lg border border-border bg-background/70 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Frame edge diff.")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                  22.1
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {text("Pixel measurement")}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/70 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Activity corr.")}
                </p>
                <p className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                  0.42
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">{text("Exploratory only")}</p>
              </div>
            </div>

            <div className="rounded-lg border border-border bg-background/70 p-3.5">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-xs font-medium">
                  <Waves className="size-3.5 text-primary" aria-hidden="true" />
                  {text("Sampled media activity (00:00 – 02:14)")}
                </span>
                <span className="font-mono text-[10px] text-muted-foreground">
                  {text("Example preview")}
                </span>
              </div>
              <div className="mt-3 flex h-12 items-end gap-1">
                {[
                  78, 86, 92, 95, 91, 88, 94, 96, 90, 84, 92, 95, 97, 93, 89, 94, 96, 92, 95, 93,
                ].map((height, index) => (
                  <div
                    key={index}
                    className="flex-1 rounded-t bg-primary/75 transition-all"
                    style={{ height: `${height}%`, opacity: 0.55 + (index % 3) * 0.15 }}
                  />
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-xs">
              <span className="flex items-center gap-2 text-muted-foreground">
                <Activity className="size-3.5 text-chart-1" aria-hidden="true" />
                {text("Exploratory measurements only · No authenticity verdict")}
              </span>
              <span className="font-mono text-[10px] uppercase text-chart-1">{text("Sample")}</span>
            </div>
          </div>
        )}

        {activeTab === "retention" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between rounded-lg border border-border bg-background/70 p-3.5">
              <div>
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Active policy")}
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {text("Legacy 30-Day Deadline (not scheduled)")}
                </p>
              </div>
              <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 font-mono text-[10px] uppercase text-primary">
                {text("Cloud policy unverified")}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-border bg-background/70 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("File signature check")}
                </p>
                <p className="mt-1 flex items-center gap-1.5 font-medium text-chart-1">
                  <CheckCircle2 className="size-3.5" aria-hidden="true" />{" "}
                  {text("Clean · Signature verified")}
                </p>
              </div>
              <div className="rounded-lg border border-border bg-background/70 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">
                  {text("Expiry automation")}
                </p>
                <p className="mt-1 font-mono font-medium">{text("Not configured")}</p>
              </div>
            </div>
            <p className="rounded-md border border-border/80 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
              {text(
                "Example screen only. Retention and media writes are disabled until server-enforced Cloud policies are deployed.",
              )}
            </p>
          </div>
        )}

        {activeTab === "disposition" && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between rounded-lg border border-border bg-background/70 p-3.5">
              <div className="flex items-center gap-3">
                <div className="flex size-9 items-center justify-center rounded-md bg-chart-1/15 text-chart-1">
                  <FileCheck2 className="size-4" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold">
                    {text("Example disposition (unverified)")}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {text("Illustrative only · Decision submissions are unavailable")}
                  </p>
                </div>
              </div>
              <ShieldCheck className="size-5 text-chart-1" aria-hidden="true" />
            </div>
            <div className="rounded-lg border border-border bg-background/70 p-3 text-xs leading-5 text-muted-foreground">
              “
              {text(
                "Legacy decision data may be modified by the case owner. It is not an authoritative review record.",
              )}
              ”
            </div>
            <div className="flex items-center justify-between font-mono text-[10px] uppercase text-muted-foreground">
              <span>{text("Illustrative activity item")}</span>
              <span className="text-primary">{text("Not a live record")}</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
