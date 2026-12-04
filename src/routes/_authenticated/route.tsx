import { createFileRoute, redirect } from "@tanstack/react-router";

import { MeetShieldShell } from "@/components/MeetShieldShell";
import { supabase } from "@/integrations/supabase/client";
import { profileQueryOptions } from "@/lib/meetshield-data";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data, error } = await supabase.auth.getUser();
    if (error || !data.user) throw redirect({ to: "/auth" });
    return { currentUser: data.user };
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(profileQueryOptions(context.currentUser.id)),
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const { currentUser } = Route.useRouteContext();
  return <MeetShieldShell user={currentUser} />;
}
