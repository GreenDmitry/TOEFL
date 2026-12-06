import { NextResponse } from "next/server";
import { guarded } from "@/lib/api/guard";
import { serverEnv } from "@/lib/env";

/**
 * Issues a short-lived (10 min) Azure Speech token so the browser SDK never
 * sees the subscription key (plan §1). Audio usage is logged in Phase 4.
 */
export const POST = guarded({ route: "azure.token", rateLimit: { limit: 10, windowSec: 60 } }, async () => {
  const env = serverEnv();
  if (!env.AZURE_SPEECH_KEY || !env.AZURE_SPEECH_REGION)
    return NextResponse.json({ error: "azure_not_configured" }, { status: 503 });

  const res = await fetch(`https://${env.AZURE_SPEECH_REGION}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
    method: "POST",
    headers: { "Ocp-Apim-Subscription-Key": env.AZURE_SPEECH_KEY, "Content-Length": "0" },
    cache: "no-store",
  });
  if (!res.ok) return NextResponse.json({ error: "azure_token_failed", status: res.status }, { status: 502 });

  return NextResponse.json(
    { token: await res.text(), region: env.AZURE_SPEECH_REGION, expiresInSec: 600 },
    { headers: { "Cache-Control": "no-store" } },
  );
});
