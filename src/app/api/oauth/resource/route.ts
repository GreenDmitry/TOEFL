import { connection } from "next/server";
import { generateProtectedResourceMetadata } from "mcp-handler";
import { mcpUrl, originOf } from "@/lib/oauth/urls";
import { SCOPE } from "@/lib/oauth/core";

/** RFC 9728 protected resource metadata for the MCP endpoint. */
export async function GET(req: Request) {
  await connection();
  const o = originOf(req);
  return Response.json(
    generateProtectedResourceMetadata({
      authServerUrls: [o],
      resourceUrl: mcpUrl(o),
      additionalMetadata: { scopes_supported: [SCOPE], resource_name: "TOEFL Prep (read-only)" },
    }),
    { headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300" } },
  );
}
export function OPTIONS() {
  return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "*" } });
}
