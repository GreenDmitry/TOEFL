import { getPublicOrigin } from "mcp-handler";

/** Public origin of this deployment (Vercel sets forwarding headers). */
export const originOf = (req: Request) => getPublicOrigin(req);
export const mcpUrl = (origin: string) => `${origin}/api/mcp`;
