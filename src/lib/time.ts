/** Offset (ms) of an IANA time zone from UTC at a given instant. */
function tzOffsetMs(timeZone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** Midnight (start of the local calendar day) in `timeZone`, as a UTC Date. */
export function startOfDayInTz(timeZone: string, now = new Date()): Date {
  const local = new Date(now.getTime() + tzOffsetMs(timeZone, now));
  const midnightLocalAsUtc = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  // Re-evaluate the offset at midnight itself (handles DST changes during the day).
  const guess = new Date(midnightLocalAsUtc - tzOffsetMs(timeZone, now));
  return new Date(midnightLocalAsUtc - tzOffsetMs(timeZone, guess));
}

/** First day of the local month in `timeZone`, as a UTC Date. */
export function startOfMonthInTz(timeZone: string, now = new Date()): Date {
  const day = startOfDayInTz(timeZone, now);
  const local = new Date(now.getTime() + tzOffsetMs(timeZone, now));
  const firstLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), 1);
  const guess = new Date(firstLocal - tzOffsetMs(timeZone, day));
  return new Date(firstLocal - tzOffsetMs(timeZone, guess));
}
