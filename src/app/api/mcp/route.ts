import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { registerTools } from "@/lib/mcp/tools";
import { SCOPE } from "@/lib/oauth/core";
import { verifyAccessToken } from "@/lib/oauth/store";

export const maxDuration = 60;

const mcp = createMcpHandler(registerTools, {
  serverInfo: { name: "toefl-prep", version: "1.0.0" },
  instructions:
    "Read-only access to one learner's TOEFL iBT (2026 format) practice data: sessions, answers, scores, weak spots, progress and vocabulary. Bands are 1–6 (0.5 steps). Start with get_overview. Answer in the language the user writes in.",
});

/** MCP endpoint for ChatGPT / Claude: bearer tokens from our OAuth server, read-only tools. */
const handler = withMcpAuth(
  mcp,
  async (_req, token) => {
    if (!token) return undefined;
    const t = await verifyAccessToken(token);
    if (!t) return undefined;
    return { token, clientId: t.clientId, scopes: [SCOPE], expiresAt: t.expiresAt, extra: { ownerId: t.ownerId } };
  },
  { required: true, requiredScopes: [SCOPE], resourceMetadataPath: "/.well-known/oauth-protected-resource" },
);

export { handler as GET, handler as POST, handler as DELETE };
