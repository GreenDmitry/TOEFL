"use client";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { buttonClass } from "@/components/ui";

const PARAMS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "resource"] as const;

/** Consent screen for ChatGPT / Claude connectors (the owner is already signed in: the proxy enforces it). */
export function Consent() {
  const sp = useSearchParams();
  const params = Object.fromEntries(PARAMS.flatMap((k) => (sp.get(k) ? [[k, sp.get(k)!]] : [])));
  const query = new URLSearchParams(params).toString();
  const [info, setInfo] = useState<{ client_name: string; redirect_host: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch(`/api/oauth/authorize?${query}`)
      .then(async (r) => {
        const b = await r.json();
        if (!r.ok) setError(b.error ?? "This request is not valid.");
        else setInfo(b);
      })
      .catch(() => setError("Could not check the request."));
  }, [query]);

  const decide = async (decision: "allow" | "deny") => {
    setBusy(true);
    const r = await fetch("/api/oauth/authorize", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...params, decision }) });
    const b = await r.json().catch(() => ({}));
    if (r.ok && b.redirect) window.location.href = b.redirect;
    else {
      setError(b.error ?? "Something went wrong.");
      setBusy(false);
    }
  };

  return (
    <div className="shadow-card w-full max-w-md rounded-3xl border border-border bg-surface p-7">
      <div className="mb-5 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-gradient-to-br from-accent to-sec-listening text-sm font-bold text-white">5.5</span>
        <div>
          <p className="font-semibold">TOEFL Prep</p>
          <p className="text-xs text-muted">Connect an AI assistant</p>
        </div>
      </div>
      {error ? (
        <p className="rounded-xl bg-bad/10 px-4 py-3 text-sm text-bad">{error}</p>
      ) : !info ? (
        <div className="h-32 animate-pulse rounded-xl bg-surface-2" />
      ) : (
        <>
          <h1 className="mb-2 text-xl font-semibold tracking-tight">
            Allow <span className="text-accent">{info.client_name}</span> to read your TOEFL data?
          </h1>
          <p className="mb-4 text-sm text-muted">Requested from {info.redirect_host}</p>
          <ul className="mb-6 space-y-2 text-sm">
            <li>✓ Read your practice sessions, answers, scores and feedback</li>
            <li>✓ Read your weak spots, progress and vocabulary</li>
            <li className="text-muted">✕ It cannot change, add or delete anything</li>
            <li className="text-muted">You can disconnect it any time in Settings → AI assistants.</li>
          </ul>
          <div className="grid gap-2">
            <button className={buttonClass.primary} disabled={busy} onClick={() => decide("allow")}>
              Allow access
            </button>
            <button className={buttonClass.ghost} disabled={busy} onClick={() => decide("deny")}>
              Deny
            </button>
          </div>
        </>
      )}
    </div>
  );
}
