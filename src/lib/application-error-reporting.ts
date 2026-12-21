type ApplicationErrorOptions = {
  boundary?: "tanstack_root_error_component";
};

export function reportApplicationError(error: unknown, context: ApplicationErrorOptions = {}) {
  if (typeof window === "undefined") return;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "Unknown application error";
  console.error("[MeetShield application error]", {
    message,
    boundary: context.boundary,
    route: window.location.pathname,
  });
}
