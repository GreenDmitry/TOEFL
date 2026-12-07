"use client";
import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { supabaseBrowser } from "@/lib/supabase/client";
import { buttonClass, inputClass } from "@/components/ui";

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Derived from the URL (not state) so it also shows after a soft navigation back to /login.
  const notOwner = params.get("error") === "not_owner";
  const message = error ?? (notOwner ? "This account is not allowed to use this app." : null);

  // A signed-in non-owner lands here: drop their session.
  useEffect(() => {
    if (!notOwner) return;
    supabaseBrowser().auth.signOut();
    // The form stays mounted across the soft redirect back here, so release the button.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset after redirect
    setBusy(false);
  }, [notOwner]);

  const safeNext = (() => {
    const n = params.get("next");
    return n && n.startsWith("/") && !n.startsWith("//") ? n : "/";
  })();

  return (
    <form
      className="grid gap-4 rounded-xl border border-border bg-surface p-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const { error } = await supabaseBrowser().auth.signInWithPassword({ email: email.trim(), password });
        if (error) {
          setError(error.message === "Invalid login credentials" ? "Wrong email or password." : error.message);
          setBusy(false);
          return;
        }
        // The proxy enforces OWNER_EMAIL; a non-owner is bounced back with ?error=not_owner.
        router.replace(safeNext);
        router.refresh();
      }}
    >
      <label className="grid gap-1.5 text-sm">
        Email
        <input
          className={inputClass}
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        Password
        <input
          className={inputClass}
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </label>
      {message && (
        <p role="alert" data-testid="login-error" className="text-sm text-bad">
          {message}
        </p>
      )}
      <button className={buttonClass.primary} disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
