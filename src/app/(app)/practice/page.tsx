import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Practice" };

export default function Page() {
  return (
    <>
      <PageHeader title="Practice" />
      <ComingSoon phase={2}>Quick practice by task type (Reading and Writing first) arrives in Phase 2; Listening in Phase 3, Speaking in Phase 4.</ComingSoon>
    </>
  );
}
