import { useEffect, useState } from "react";

/**
 * Brand entrance. Fades as soon as the shell is ready and never waits on the
 * network. A 1.2s cap keeps it from covering the page if startup stalls.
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
    }, 850);

    return () => window.clearTimeout(maxWaitTimer);
  }, [ready]);

  useEffect(() => {
    if (phase !== "fading") return;
    const unmountTimer = window.setTimeout(() => setPhase("hidden"), 150);
    return () => window.clearTimeout(unmountTimer);
  }, [phase]);

  if (phase === "hidden") return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-hidden={phase === "fading"}
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-background transition-opacity duration-150 ease-out ${
        phase === "fading" ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div className="flex flex-col items-center gap-5">
        <div
          aria-hidden="true"
          className="relative flex size-64 items-center justify-center sm:size-72"
        >
          <div className="absolute inset-2 rounded-full border border-primary/10" />
          <div className="absolute inset-4 rounded-full border-[3px] border-transparent border-t-primary border-r-chart-2 motion-safe:animate-[spin_2.8s_linear_infinite] motion-reduce:animate-none" />
          <div className="absolute inset-8 rounded-full border border-primary/10 bg-primary/5 shadow-[0_0_70px_rgba(45,212,191,0.12)]" />
          <img
            src="/meetshield-logo.png"
            alt=""
            fetchPriority="high"
            className="relative z-10 size-40 rounded-full object-cover drop-shadow-[0_0_24px_rgba(45,212,191,0.28)]"
          />
        </div>
        <div className="text-center">
          <p className="text-sm font-semibold tracking-wide text-foreground">MeetShield</p>
          <p className="mt-1 font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
            Initializing forensic vault
          </p>
        </div>
        <div aria-hidden="true" className="h-1 w-48 overflow-hidden rounded-full bg-border/70">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-chart-4 via-primary to-chart-2 motion-safe:animate-[splash-bar_0.9s_ease-in-out_infinite] motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
