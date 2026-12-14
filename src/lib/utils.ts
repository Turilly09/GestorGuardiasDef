import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { parseISO, format, subDays } from "date-fns"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Returns ISO weekday (1 = Monday, ..., 5 = Friday, 6 = Saturday, 7 = Sunday)
 * from a YYYY-MM-DD date string. Returns 0 if invalid.
 */
export function getDayOfWeekFromDateStr(dateStr?: string): number {
  if (!dateStr) return 0;
  try {
    const d = parseISO(dateStr);
    if (isNaN(d.getTime())) return 0;
    const raw = d.getDay();
    return raw === 0 ? 7 : raw;
  } catch {
    return 0;
  }
}

/**
 * Returns the most recent date (today or earlier) matching the given ISO weekday (1=Mon..7=Sun).
 */
export function getMostRecentDateForWeekday(targetDayOfWeek: number, referenceDate: Date = new Date()): string {
  const refRaw = referenceDate.getDay();
  const refIso = refRaw === 0 ? 7 : refRaw;
  const diff = (refIso - targetDayOfWeek + 7) % 7;
  return format(subDays(referenceDate, diff), 'yyyy-MM-dd');
}
