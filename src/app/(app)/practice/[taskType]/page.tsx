import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { TASK_SPECS, type TaskType } from "@config/exam";
import { PHASE2_TASK_TYPES } from "@/lib/bank/tasks";
import { PageHeader } from "@/components/ui";
import { PracticeSession } from "@/components/practice/session";

export function generateStaticParams() {
  return PHASE2_TASK_TYPES.map((taskType) => ({ taskType }));
}

export async function generateMetadata({ params }: PageProps<"/practice/[taskType]">): Promise<Metadata> {
  const { taskType } = await params;
  return { title: TASK_SPECS[taskType as TaskType]?.label ?? "Practice" };
}

export default async function Page({ params }: PageProps<"/practice/[taskType]">) {
  const { taskType } = await params;
  if (!PHASE2_TASK_TYPES.includes(taskType as TaskType)) notFound();
  const spec = TASK_SPECS[taskType as TaskType];
  return (
    <>
      <PageHeader
        title={spec.label}
        subtitle={
          <>
            <Link href="/practice" className="hover:underline">
              Practice
            </Link>{" "}
            · <span className="capitalize">{spec.section}</span>
          </>
        }
      />
      {/* the session reads ?focus= from the URL */}
      <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
        <PracticeSession taskType={taskType as TaskType} />
      </Suspense>
    </>
  );
}
