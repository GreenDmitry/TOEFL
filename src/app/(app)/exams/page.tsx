import type { Metadata } from "next";
import { ComingSoon, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Exams" };

export default function Page() {
  return (
    <>
      <PageHeader title="Exams" />
      <ComingSoon phase={5}>The Exam Generator and Exam Library (full / section / task-type / custom tests, save, retake, resume) arrive in Phase 5.</ComingSoon>
    </>
  );
}
