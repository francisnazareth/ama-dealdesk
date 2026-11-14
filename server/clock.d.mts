export type Clock = () => Date;
export const getNow: Clock;
export function isCalendarDate(value: unknown): value is string;
export function calendarDate(now?: Date, timeZone?: string): string;
export function daysUntil(deadline: string, now?: Date, timeZone?: string): number;
export function relativeDays(days: number): string;
export function formatDate(date: string, options?: Intl.DateTimeFormatOptions): string;
