import type { Metadata } from "next";
import { Suspense } from "react";
import { AttemptView } from "./attempt-view";

export const metadata: Metadata = { title: "Past session" };

export default function Page() {
  return (
    <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
      <AttemptView />
    </Suspense>
  );
}
