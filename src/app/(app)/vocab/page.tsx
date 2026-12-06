import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Vocabulary" };

export default function Page() {
  return (
    <>
      <PageHeader title="Vocabulary" />
      <ComingSoon phase={5}>Spaced-repetition (SM-2) vocabulary review arrives in Phase 5.</ComingSoon>
    </>
  );
}
