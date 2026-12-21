import { createFileRoute, redirect } from "@tanstack/react-router";

import { MeetShieldShell } from "@/components/MeetShieldShell";
import { authUserQueryOptions } from "@/lib/auth-profile";
import { profileQueryOptions } from "@/lib/meetshield-data";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async ({ context }) => {
    try {
      const currentUser = await context.queryClient.ensureQueryData(authUserQueryOptions());
      return { currentUser };
    } catch {
      throw redirect({ to: "/auth" });
    }
  },
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(profileQueryOptions(context.currentUser.id)),
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { currentUser } = Route.useRouteContext();
  return <MeetShieldShell user={currentUser} />;
}
