// Bundles src/sw/sw.ts → public/sw.js with an injected precache manifest.
// Runs before `next build` (see package.json "prebuild"). Kept independent of
// Next's bundler so it works with Turbopack and Cache Components.
import { build } from "esbuild";
import { getManifest } from "@serwist/build";
import { randomUUID } from "node:crypto";

const revision = process.env.VERCEL_GIT_COMMIT_SHA || randomUUID();

const { manifestEntries, warnings } = await getManifest({
  globDirectory: "public",
  globPatterns: ["icons/*.png", "apple-touch-icon.png"],
  globIgnores: ["sw.js"],
});
manifestEntries.push({ url: "/~offline", revision }, { url: "/manifest.webmanifest", revision });
warnings.forEach((w) => console.warn("[sw]", w));

await build({
  entryPoints: ["src/sw/sw.ts"],
  outfile: "public/sw.js",
  bundle: true,
  format: "iife",
  target: ["safari15", "chrome100"],
  minify: process.env.NODE_ENV !== "development",
  define: {
    "self.__SW_MANIFEST": JSON.stringify(manifestEntries),
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  logLevel: "warning",
});
console.log(`[sw] public/sw.js built with ${manifestEntries.length} precache entries`);
