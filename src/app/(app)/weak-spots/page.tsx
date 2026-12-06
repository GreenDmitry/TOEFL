import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Weak spots" };

export default function Page() {
  return (
    <>
      <PageHeader title="Weak spots" />
      <ComingSoon phase={2}>Top error categories with trends and one-click targeted drills arrive with the error log in Phase 2.</ComingSoon>
    </>
  );
}
