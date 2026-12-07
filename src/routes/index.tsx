import { createFileRoute } from "@tanstack/react-router";

import { LandingPage } from "@/components/landing/LandingPage";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MeetShield | On-Device Media Review & Case Vault" },
      {
        name: "description",
        content:
          "On-device exploratory media measurements, human review workflows, retention controls, and branded PDF case reports.",
      },
      { property: "og:title", content: "MeetShield | On-Device Media Review & Case Vault" },
      {
        property: "og:description",
        content:
          "On-device exploratory media measurements, human review workflows, retention controls, and branded PDF case reports.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LandingPage,
});
