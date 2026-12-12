import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { listConnections, revokeClient } from "@/lib/oauth/store";
import { mcpUrl, originOf } from "@/lib/oauth/urls";

/** Settings → AI assistants: the server address and the connected assistants. */
export const GET = guarded({ route: "ai.connections" }, async (req, { user }) =>
  NextResponse.json({ server_url: mcpUrl(originOf(req)), connections: await listConnections(user.id) }),
);

/** Disconnect one assistant: all its tokens stop working immediately. */
export const DELETE = guarded({ route: "ai.connections" }, async (req, { user }) => {
  const clientId = new URL(req.url).searchParams.get("client_id");
  if (!clientId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  await revokeClient(user.id, clientId);
  return NextResponse.json({ ok: true });
});
