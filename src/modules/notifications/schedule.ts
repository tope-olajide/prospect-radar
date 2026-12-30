export type NotificationCadence = "immediate" | "daily" | "weekly";

const DIGEST_HOUR = 8;

export function isValidTimeZone(value: unknown): value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 80) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function localParts(instant: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(value("year")),
    month: Number(value("month")),
    day: Number(value("day")),
    hour: Number(value("hour")),
    minute: Number(value("minute")),
    second: Number(value("second")),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(value("weekday")),
  };
}

function zonedTimeToUtc(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): string {
  const civil = Date.UTC(year, month - 1, day, hour, minute, 0);
  let instant = civil;
  for (let iteration = 0; iteration < 3; iteration += 1) {
    const parts = localParts(new Date(instant), timeZone);
    const localAsUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const offset = localAsUtc - instant;
    instant = civil - offset;
  }
  return new Date(instant).toISOString();
}

function addCivilDays(
  year: number,
  month: number,
  day: number,
  days: number,
): { year: number; month: number; day: number } {
  const value = new Date(Date.UTC(year, month - 1, day + days));
  return { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() };
}

export function nextDigestAt(now: Date, cadence: NotificationCadence, timeZone: string): Date {
  if (cadence === "immediate") return now;
  const parts = localParts(now, timeZone);
  let days = 0;
  if (cadence === "weekly") {
    let untilMonday = (1 - parts.weekday + 7) % 7;
    if (untilMonday === 0) {
      const todayAt = new Date(
        zonedTimeToUtc(parts.year, parts.month, parts.day, DIGEST_HOUR, 0, timeZone),
      );
      if (todayAt.getTime() <= now.getTime()) untilMonday = 7;
    }
    days = untilMonday;
  }
  let date = addCivilDays(parts.year, parts.month, parts.day, days);
  let candidate = zonedTimeToUtc(date.year, date.month, date.day, DIGEST_HOUR, 0, timeZone);
  if (days === 0 && new Date(candidate).getTime() <= now.getTime()) {
    date = addCivilDays(date.year, date.month, date.day, 1);
    candidate = zonedTimeToUtc(date.year, date.month, date.day, DIGEST_HOUR, 0, timeZone);
  }
  return new Date(candidate);
}
