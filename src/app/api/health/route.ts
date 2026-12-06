import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { configStatus } from "@/lib/env";

/** Owner-only status check: who am I + which integrations are configured (booleans only). */
export const GET = guarded({ route: "health" }, async (_req, { user }) =>
  NextResponse.json({ ok: true, user: { id: user.id, email: user.email }, config: configStatus() }),
);
