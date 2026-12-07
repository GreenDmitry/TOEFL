import { AppShell } from "@/components/app-shell";
import { JobsProvider } from "@/components/jobs/jobs-provider";
import { JobsTray } from "@/components/jobs/jobs-tray";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <JobsProvider>
      <AppShell>{children}</AppShell>
      <JobsTray />
    </JobsProvider>
  );
}
