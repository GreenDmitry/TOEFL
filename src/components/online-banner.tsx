"use client";
import { useSyncExternalStore } from "react";

const subscribe = (cb: () => void) => {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
};

export function useOnline() {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}

export function OnlineBanner() {
  const online = useOnline();
  if (online) return null;
  return (
    <div role="status" className="border-b border-border bg-surface-2 px-4 py-2 text-center text-xs text-muted">
      You&apos;re offline. Cached practice still works; scoring syncs when you&apos;re back online.
    </div>
  );
}
