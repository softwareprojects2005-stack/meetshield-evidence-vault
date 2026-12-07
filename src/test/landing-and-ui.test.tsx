import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { AppSplash } from "@/components/AppSplash";
import { HeroConsolePreview } from "@/components/landing/HeroConsolePreview";
import { ThemeToggle } from "@/components/ThemeToggle";
import { ThemeProvider } from "@/lib/theme";
import { routeTree } from "@/routeTree.gen";

describe("App routing coverage", () => {
  it("matches all public and authenticated MeetShield routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of ["/", "/auth", "/dashboard", "/cases", "/retention", "/profile", "/settings"]) {
      const matches = router.matchRoutes(path);
      expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
    }
  });
});

describe("Theme toggling, hero console preview, and splash screen", () => {
  it("toggles document dark/light class cleanly", () => {
    render(
      <ThemeProvider>
        <ThemeToggle />
      </ThemeProvider>,
    );
    const button = screen.getByRole("button");
    const initialHasDark = document.documentElement.classList.contains("dark");
    fireEvent.click(button);
    expect(document.documentElement.classList.contains("dark")).toBe(!initialHasDark);
  });

  it("shows exploratory measurements and switches retention and review tabs", () => {
    render(<HeroConsolePreview />);
    expect(screen.getByText(/Mean luminance/i)).toBeInTheDocument();
    expect(screen.getByText(/No authenticity verdict/i)).toBeInTheDocument();
    expect(screen.queryByText(/Confidence/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Retention vault/i }));
    expect(screen.getByText(/Legacy 30-Day Deadline \(not scheduled\)/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Review decision/i }));
    expect(screen.getByText(/Example disposition \(unverified\)/i)).toBeInTheDocument();
    expect(screen.getByText(/Decision submissions are unavailable/i)).toBeInTheDocument();
  });

  it("unmounts splash promptly without artificial delay once ready", () => {
    vi.useFakeTimers();
    const { rerender } = render(<AppSplash ready={false} />);
    expect(screen.getByText(/Initializing forensic vault/i)).toBeInTheDocument();

    rerender(<AppSplash ready={true} />);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(screen.queryByText(/Initializing forensic vault/i)).not.toBeInTheDocument();
    vi.useRealTimers();
  });
});
