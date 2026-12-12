import { AppShell } from "@/components/app-shell";
import { JobsProvider } from "@/components/jobs/jobs-provider";
import { JobsTray } from "@/components/jobs/jobs-tray";
import { LookupProvider } from "@/components/vocab/lookup-provider";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <JobsProvider>
      <LookupProvider>
        <AppShell>{children}</AppShell>
      </LookupProvider>
      <JobsTray />
    </JobsProvider>
  );
}
