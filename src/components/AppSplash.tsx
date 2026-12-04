import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

/**
 * Minimal-duration boot splash shown only while essential client/auth bootstrap
 * completes. Immediately begins fading once ready, with a hard 950ms ceiling
 * so it never introduces artificial delay.
 */
export function AppSplash({ ready }: { ready: boolean }) {
  const [phase, setPhase] = useState<"visible" | "fading" | "hidden">("visible");

  useEffect(() => {
    if (ready) {
      setPhase((current) => (current === "hidden" ? "hidden" : "fading"));
      return;
    }

    const maxWaitTimer = window.setTimeout(() => {
      setPhase((current) => (current === "hidden" ? "hidden" : "fading"));
    }, 900);

    return () => window.clearTimeout(maxWaitTimer);
  }, [ready]);

  useEffect(() => {
    if (phase !== "fading") return;
    const unmountTimer = window.setTimeout(() => setPhase("hidden"), 220);
    return () => window.clearTimeout(unmountTimer);
  }, [phase]);

  if (phase === "hidden") return null;

  return (
    <div
      aria-hidden={phase === "fading"}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-background transition-opacity duration-200 ease-out ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-4">
        <div className="relative flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/20">
          <ShieldCheck className="size-6" aria-hidden="true" />
          <span className="absolute -inset-1 rounded-2xl border border-primary/30 animate-pulse" aria-hidden="true" />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold tracking-wide text-foreground">MeetShield</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Initializing forensic vault
          </p>
        </div>
        <div className="h-0.5 w-32 overflow-hidden rounded-full bg-border">
          <div className="h-full w-1/2 animate-[splash-bar_0.9s_ease-in-out_infinite] rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}
