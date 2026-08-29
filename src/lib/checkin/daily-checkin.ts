export const DAILY_CHECKIN_REASONS = ["UNEXPECTED_EXPENSE", "IMPULSE_PURCHASE", "TRANSPORT", "FOOD", "EMERGENCY", "OTHER"] as const;
export type DailyCheckinReason = (typeof DAILY_CHECKIN_REASONS)[number];

export interface DailyCheckinSchedule {
  readonly zone: string;
  readonly openingWallTime: string;
  readonly closingLocalDate: string;
}

export function resolveDailyCheckinAvailability(now: string, schedule: DailyCheckinSchedule): { readonly effectiveLocalDate: string; readonly submittedAt: string } {
  const nowMs = Date.parse(now);
  if (Number.isNaN(nowMs)) throw new TypeError("Check-in now must be a UTC instant");
  validateSchedule(schedule);
  const local = localParts(new Date(nowMs), schedule.zone);
  if (local.date > schedule.closingLocalDate) throw new RangeError("Check-in date is in the future");
  if (local.date < schedule.closingLocalDate) throw new RangeError("Check-in window is closed");
  if (local.time < schedule.openingWallTime) throw new RangeError("Check-in opening time has not arrived");
  return Object.freeze({ effectiveLocalDate: local.date, submittedAt: new Date(nowMs).toISOString() });
}

export function validateSchedule(schedule: DailyCheckinSchedule): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(schedule.closingLocalDate) || Number.isNaN(Date.parse(`${schedule.closingLocalDate}T00:00:00.000Z`))) throw new TypeError("Check-in closing local date is invalid");
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(schedule.openingWallTime)) throw new TypeError("Check-in opening wall time is invalid");
  try { new Intl.DateTimeFormat("en-CA", { timeZone: schedule.zone }); } catch { throw new TypeError("Check-in IANA zone is invalid"); }
  if (countWallTimeMatches(schedule) !== 1) throw new RangeError("Check-in schedule has an ambiguous or nonexistent opening time");
}

function countWallTimeMatches(schedule: DailyCheckinSchedule): number {
  const start = Date.parse(`${schedule.closingLocalDate}T00:00:00.000Z`) - 14 * 60 * 60_000;
  let matches = 0;
  for (let offset = 0; offset <= 28 * 60; offset += 1) {
    const parts = localParts(new Date(start + offset * 60_000), schedule.zone);
    if (parts.date === schedule.closingLocalDate && parts.time === schedule.openingWallTime) matches += 1;
  }
  return matches;
}

function localParts(value: Date, zone: string): { readonly date: string; readonly time: string } {
  const formatter = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const parts = Object.fromEntries(formatter.formatToParts(value).filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}
