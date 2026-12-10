import { NextResponse } from "next/server";
import { z } from "zod";
import { guarded } from "@/lib/api/guard";
import { recordUsage } from "@/lib/ai/budget";

const Body = z.object({ seconds: z.number().min(0).max(1800), route: z.enum(["speaking.repeat", "speaking.interview"]) });

/** The browser streams audio to Azure itself; it reports the seconds here so usage and budget stay complete. */
export const POST = guarded({ route: "speaking.usage", rateLimit: { limit: 30, windowSec: 60 } }, async (req, { user }) => {
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const costUsd = await recordUsage({
    ownerId: user.id,
    route: parsed.data.route,
    scope: "daily",
    model: "azure-speech-pronunciation",
    audioSeconds: parsed.data.seconds,
  });
  return NextResponse.json({ ok: true, costUsd });
});
