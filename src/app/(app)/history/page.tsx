import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "History" };

export default function Page() {
  return (
    <>
      <PageHeader title="History" />
      <ComingSoon phase={2}>Every completed attempt will be stored here permanently, starting with the Phase 2 task types.</ComingSoon>
    </>
  );
}
