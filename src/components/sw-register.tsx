"use client";
import { useEffect } from "react";

/**
 * Registers /sw.js in production builds. Classic (non-module) worker for
 * the widest iOS Safari support.
 */
export function SwRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch((e) => console.warn("SW registration failed", e));
  }, []);
  return null;
}
