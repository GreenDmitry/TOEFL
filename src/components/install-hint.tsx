"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import { buttonClass } from "./ui";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const DISMISS_KEY = "install-hint-dismissed";
const noop = () => () => {};

function isStandalone() {
  return (
    matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/**
 * Install prompt: native prompt on Chrome/Edge (desktop & Android),
 * "Share → Add to Home Screen" instructions on iOS Safari.
 */
export function InstallHint({ always = false }: { always?: boolean }) {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const env = useSyncExternalStore(
    noop,
    () => (isStandalone() ? "standalone" : isIos() ? "ios" : "browser"),
    () => "ssr",
  );

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read persisted flag after mount
    setDismissed(!always && localStorage.getItem(DISMISS_KEY) === "1");
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, [always]);

  if (env === "ssr" || dismissed) return null;
  if (env === "standalone")
    return always ? <p className="text-sm text-muted">Installed — running as an app.</p> : null;
  if (env === "browser" && !deferred)
    return always ? (
      <p className="text-sm text-muted">Use your browser&apos;s menu → “Install app” (Chrome / Edge) to install.</p>
    ) : null;

  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-accent-soft px-4 py-3 text-sm">
      <div className="flex-1">
        {env === "ios" ? (
          <>
            <strong className="font-medium">Install on iPhone:</strong> tap <ShareGlyph /> Share, then{" "}
            <em>Add to Home Screen</em>. The app then opens full-screen and keeps you signed in.
          </>
        ) : (
          <>
            <strong className="font-medium">Install TOEFL Prep</strong> for a full-screen app with offline practice.
          </>
        )}
      </div>
      {deferred && (
        <button
          className={buttonClass.primary}
          onClick={async () => {
            await deferred.prompt();
            await deferred.userChoice;
            setDeferred(null);
          }}
        >
          Install
        </button>
      )}
      {!always && (
        <button
          className={buttonClass.ghost}
          onClick={() => {
            localStorage.setItem(DISMISS_KEY, "1");
            setDismissed(true);
          }}
        >
          Dismiss
        </button>
      )}
    </div>
  );
}

function ShareGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="inline size-4 align-[-3px]" fill="none" stroke="currentColor" strokeWidth={1.8} aria-label="Share">
      <path d="M12 3v12M8 7l4-4 4 4M5 11v9h14v-9" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
