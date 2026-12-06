import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = { title: "Offline" };

/** Precached by the service worker; shown when a page isn't cached and the network is down. */
export default function OfflinePage() {
  return (
    <main className="pt-safe flex min-h-dvh items-center justify-center px-6 text-center">
      <div className="max-w-sm">
        <h1 className="text-xl font-semibold">You&apos;re offline</h1>
        <p className="mt-2 text-sm text-muted">
          This page hasn&apos;t been cached yet. Pages you&apos;ve opened before keep working offline; reconnect to load
          new ones.
        </p>
        <Link href="/" className="mt-6 inline-block text-sm text-accent underline underline-offset-2">
          Try the dashboard
        </Link>
      </div>
    </main>
  );
}
