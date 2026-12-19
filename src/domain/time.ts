/**
 * Wall-clock time in a fixed IANA timezone (SPECS §7, OQ-6): a post scheduled for 19:00
 * Europe/Sofia stays 19:00 Sofia time wherever the device is. Stored as UTC + timezone.
 */

export interface WallTime {
  year: number;
  /** 1-12 */
  month: number;
  day: number;
  hour: number;
  minute: number;
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

/** Wall time of a UTC instant in a timezone. */
export function utcToWallTime(utc: string | number | Date, timeZone: string): WallTime {
  const parts = formatter(timeZone).formatToParts(new Date(utc));
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? 0);
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour: get('hour') % 24,
    minute: get('minute'),
  };
}

const wallToMs = (w: WallTime) => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute);

/** UTC instant (ISO string) of a wall time in a timezone. */
export function wallTimeToUtc(wall: WallTime, timeZone: string): string {
  const target = wallToMs(wall);
  // Two passes handle the offset changing between the guess and the result (DST).
  let guess = target;
  for (let i = 0; i < 2; i++) {
    const offset = wallToMs(utcToWallTime(guess, timeZone)) - guess;
    guess = target - offset;
  }
  return new Date(guess).toISOString();
}

/** Device timezone, used when a post is first scheduled. */
export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
}

const pad = (n: number) => String(n).padStart(2, '0');

export function formatWallTime(w: WallTime): string {
  return `${w.year}-${pad(w.month)}-${pad(w.day)} ${pad(w.hour)}:${pad(w.minute)}`;
}

/** Parses "YYYY-MM-DD HH:mm" (web fallback input). */
export function parseWallTime(text: string): WallTime | null {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})\s*$/.exec(text);
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number) as [number, number, number, number, number];
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    hour > 23 ||
    minute > 59
  ) {
    return null;
  }
  return { year, month, day, hour, minute };
}

const sameWall = (a: WallTime, b: WallTime) =>
  a.year === b.year && a.month === b.month && a.day === b.day && a.hour === b.hour && a.minute === b.minute;

/**
 * How a wall time maps to real instants in a timezone (SPECS §7: validate ambiguous and
 * nonexistent daylight-saving times).
 * - ok: exactly one instant.
 * - nonexistent: the clocks jump over it (spring forward); `utc` is the instant the same
 *   offset arithmetic gives, which falls after the gap.
 * - ambiguous: it happens twice (fall back); `utc` is the earlier one, `later` the second.
 */
export type WallTimeCheck =
  | { kind: 'ok'; utc: string }
  | { kind: 'nonexistent'; utc: string }
  | { kind: 'ambiguous'; utc: string; later: string };

export function checkWallTime(wall: WallTime, timeZone: string): WallTimeCheck {
  const target = wallToMs(wall);
  const day = 24 * 3600 * 1000;
  const offsets = new Set<number>();
  for (const probe of [target - day, target, target + day]) {
    offsets.add(wallToMs(utcToWallTime(probe, timeZone)) - probe);
  }
  const matches = [...offsets]
    .map((offset) => target - offset)
    .filter((utc) => sameWall(utcToWallTime(utc, timeZone), wall))
    .sort((a, b) => a - b);
  const unique = [...new Set(matches)];
  if (unique.length === 0) return { kind: 'nonexistent', utc: wallTimeToUtc(wall, timeZone) };
  if (unique.length === 1) return { kind: 'ok', utc: new Date(unique[0]!).toISOString() };
  return {
    kind: 'ambiguous',
    utc: new Date(unique[0]!).toISOString(),
    later: new Date(unique[unique.length - 1]!).toISOString(),
  };
}
