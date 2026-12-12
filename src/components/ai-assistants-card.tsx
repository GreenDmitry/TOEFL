"use client";
import { useCallback, useEffect, useState } from "react";
import { Card, CardTitle, buttonClass } from "./ui";

interface Connection {
  client_id: string;
  name: string;
  connected_at: string;
  last_used_at: string | null;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "never");

/** Settings → AI assistants: connect ChatGPT / Claude over MCP (read-only, OAuth sign-in) and disconnect them. */
export function AiAssistantsCard() {
  const [url, setUrl] = useState<string | null>(null);
  const [list, setList] = useState<Connection[] | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/ai-connections").catch(() => null);
    if (!r?.ok) return setList([]);
    const b = (await r.json()) as { server_url: string; connections: Connection[] };
    setUrl(b.server_url);
    setList(b.connections);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch-on-mount
    void load();
  }, [load]);

  return (
    <Card>
      <CardTitle hint="read-only">AI assistants</CardTitle>
      <p className="mb-4 text-sm text-muted">
        Let ChatGPT or Claude read your practice data and ask things like “Analyse my last month and tell me what to focus on”. They can only
        read — never change anything.
      </p>
      <ol className="mb-4 list-decimal space-y-3 pl-5 text-sm">
        <li>
          Copy the server address:
          <div className="mt-1.5 flex gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-surface-2 px-3 py-2 text-xs">{url ?? "…"}</code>
            <button
              className={`${buttonClass.secondary} px-3 py-1.5 text-xs`}
              disabled={!url}
              onClick={async () => {
                await navigator.clipboard.writeText(url!);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }}
            >
              {copied ? "Copied ✓" : "Copy"}
            </button>
          </div>
        </li>
        <li>
          <b>ChatGPT</b> (in a browser, chatgpt.com): Settings → <b>Apps / Plugins</b> → <b>Add custom MCP server</b> (in some plans under
          “Developer mode”) → paste the address → Authentication: <b>OAuth</b> → Create.
        </li>
        <li>
          <b>Claude</b> (claude.ai): Settings → <b>Connectors</b> → <b>Add custom connector</b> → paste the address → Add.
        </li>
        <li>
          A <b>TOEFL Prep</b> page opens: sign in with your usual email and password → <b>Allow access</b>.
        </li>
        <li>Ask in the chat, in any language — the assistant answers in the same one.</li>
      </ol>

      <p className="mb-2 text-sm font-medium">Connected</p>
      {!list ? (
        <div className="h-10 animate-pulse rounded-xl bg-surface-2" />
      ) : list.length === 0 ? (
        <p className="text-sm text-muted">No assistant is connected.</p>
      ) : (
        <ul className="divide-y divide-border rounded-xl border border-border">
          {list.map((c) => (
            <li key={c.client_id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{c.name}</span>
                <span className="text-xs text-muted">
                  connected {when(c.connected_at)} · last used {when(c.last_used_at)}
                </span>
              </span>
              <button
                className="rounded-lg border border-bad/40 px-2.5 py-1 text-xs text-bad hover:bg-bad/10"
                onClick={async () => {
                  await fetch(`/api/ai-connections?client_id=${encodeURIComponent(c.client_id)}`, { method: "DELETE" });
                  void load();
                }}
              >
                Disconnect
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
