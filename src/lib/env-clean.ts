/**
 * Normalises an env value pasted into a dashboard: trims whitespace/newlines
 * and strips one pair of surrounding quotes. Returns undefined for empty values.
 */
export function cleanEnv(v: string | undefined | null): string | undefined {
  if (v == null) return undefined;
  let s = v.trim();
  if (s.length >= 2 && ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))))
    s = s.slice(1, -1).trim();
  return s === "" ? undefined : s;
}
