import { createFileRoute } from "@tanstack/react-router";

import { LandingPage } from "@/components/landing/LandingPage";

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "MeetShield | Zero-Egress Meeting Forensics & Evidence Vault" },
      {
        name: "description",
        content:
          "Browser-native meeting forensic analysis, AV-sync & rPPG verification, policy-driven media retention, and branded PDF evidence reports.",
      },
      { property: "og:title", content: "MeetShield | Zero-Egress Meeting Forensics & Evidence Vault" },
      {
        property: "og:description",
        content:
          "Browser-native meeting forensic analysis, AV-sync & rPPG verification, policy-driven media retention, and branded PDF evidence reports.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: LandingPage,
});
