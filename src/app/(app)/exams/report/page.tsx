import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/ui";
import { ExamReportView } from "@/components/exams/exam-report";

export const metadata: Metadata = { title: "Exam report" };

export default function Page() {
  return (
    <>
      <PageHeader title="Exam report" />
      <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-2" />}>
        <ExamReportView />
      </Suspense>
    </>
  );
}
