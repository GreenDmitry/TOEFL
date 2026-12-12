import type { Metadata } from "next";
import { Suspense } from "react";
import { Consent } from "./consent";

export const metadata: Metadata = { title: "Allow access" };

export default function Page() {
  return (
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <Suspense fallback={<div className="h-64 w-full max-w-md animate-pulse rounded-3xl bg-surface-2" />}>
        <Consent />
      </Suspense>
    </main>
  );
}
