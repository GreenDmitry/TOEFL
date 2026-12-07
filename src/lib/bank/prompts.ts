import { readFileSync } from "node:fs";
import path from "node:path";
import type { TaskType } from "@config/exam";

/**
 * Loads versioned prompt files from /prompts (plan §10). Each file may start
 * with a front-matter block containing `version: N`.
 */
export interface PromptFile {
  name: string;
  version: string;
  body: string;
}

const cache = new Map<string, PromptFile>();
const ROOT = path.join(process.cwd(), "prompts");

export function loadPrompt(rel: string): PromptFile {
  const hit = cache.get(rel);
  if (hit) return hit;
  const raw = readFileSync(path.join(ROOT, rel), "utf8");
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(raw);
  const version = m ? (/version:\s*(\S+)/.exec(m[1])?.[1] ?? "0") : "0";
  const file = { name: rel, version, body: (m ? raw.slice(m[0].length) : raw).trim() };
  cache.set(rel, file);
  return file;
}

export const loadExemplar = (t: TaskType): unknown =>
  JSON.parse(readFileSync(path.join(ROOT, t, "exemplar.json"), "utf8"));

/** e.g. "complete_the_words/generate@1+_shared/generate.system@1" */
export const versionTag = (files: PromptFile[]) =>
  files.map((f) => `${f.name.replace(/\.md$/, "")}@${f.version}`).join("+");
