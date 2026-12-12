import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { pkceMatches, randomToken, validMetadataUrl, validRedirectUri } from "./core";

describe("oauth core", () => {
  it("PKCE S256", () => {
    const verifier = randomToken(48);
    const challenge = createHash("sha256").update(verifier).digest("base64url");
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches(verifier + "x", challenge)).toBe(false);
    expect(pkceMatches("short", challenge)).toBe(false);
  });
  it("redirect URIs: https or localhost only, no fragments", () => {
    expect(validRedirectUri("https://chatgpt.com/connector_platform_oauth_redirect")).toBe(true);
    expect(validRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(validRedirectUri("http://localhost:6274/callback")).toBe(true);
    expect(validRedirectUri("http://evil.example/cb")).toBe(false);
    expect(validRedirectUri("https://x.example/cb#frag")).toBe(false);
    expect(validRedirectUri("javascript:alert(1)")).toBe(false);
  });
  it("client metadata documents: public https URLs only", () => {
    expect(validMetadataUrl("https://claude.ai/oauth/mcp-oauth-client-metadata")).toBe(true);
    expect(validMetadataUrl("https://127.0.0.1/meta")).toBe(false);
    expect(validMetadataUrl("https://localhost/meta")).toBe(false);
    expect(validMetadataUrl("http://example.com/meta")).toBe(false);
    expect(validMetadataUrl("https://example.com/")).toBe(false);
  });
  it("tokens are long and unique", () => {
    const a = randomToken();
    expect(a.length).toBeGreaterThanOrEqual(43);
    expect(a).not.toBe(randomToken());
  });
});
