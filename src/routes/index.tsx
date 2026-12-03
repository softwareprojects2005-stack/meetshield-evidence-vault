import { createFileRoute, Navigate } from "@tanstack/react-router";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MeetShield | Forensic case management" },
      { name: "description", content: "Secure workspace for case records and evidence review." },
      { property: "og:title", content: "MeetShield | Forensic case management" },
      { property: "og:description", content: "Secure workspace for case records and evidence review." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Index() {
  return <Navigate to="/auth" replace />;
}
