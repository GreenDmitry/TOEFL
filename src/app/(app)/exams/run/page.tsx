import type { Metadata } from "next";
import { Suspense } from "react";
import { ExamRunner } from "@/components/exams/exam-runner";

export const metadata: Metadata = { title: "Exam" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-48 animate-pulse rounded-2xl bg-surface-2" />}>
      <ExamRunner />
    </Suspense>
  );
}
