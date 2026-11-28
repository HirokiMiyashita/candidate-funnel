import { z } from "zod";

/**
 * 営業時間（JST）。LINE の自動返信を営業時間外だけ送るために使う。管理画面の「LINE の自動返信」で編集。
 * 祝日の判定はサーバーで行う（src/server/business-hours.ts）
 */

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Weekday = (typeof WEEKDAYS)[number];
export const WEEKDAY_LABEL: Record<Weekday, string> = {
  mon: "月",
  tue: "火",
  wed: "水",
  thu: "木",
  fri: "金",
  sat: "土",
  sun: "日",
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "時刻は 00:00〜23:59 で入力してください");

const daySchema = z
  .object({ open: z.boolean(), start: time, end: time })
  .refine((d) => !d.open || d.start < d.end, { message: "終了は開始より後の時刻にしてください", path: ["end"] });

export const businessHoursSchema = z.object({
  days: z.object({
    mon: daySchema,
    tue: daySchema,
    wed: daySchema,
    thu: daySchema,
    fri: daySchema,
    sat: daySchema,
    sun: daySchema,
  }),
  /** 祝日は休み */
  closedOnHolidays: z.boolean(),
});

export type BusinessHours = z.infer<typeof businessHoursSchema>;

const weekday = { open: true, start: "10:00", end: "19:00" };
const closed = { open: false, start: "10:00", end: "19:00" };

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  days: { mon: weekday, tue: weekday, wed: weekday, thu: weekday, fri: weekday, sat: closed, sun: closed },
  closedOnHolidays: true,
};

export function parseBusinessHours(raw: unknown): BusinessHours {
  const parsed = businessHoursSchema.safeParse(raw);
  return parsed.success ? parsed.data : DEFAULT_BUSINESS_HOURS;
}

const jstParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Asia/Tokyo",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** 営業時間内か（isHoliday: その日が祝日か。JST の日付で判定したもの） */
export function isWithinBusinessHours(hours: BusinessHours, now: Date, isHoliday: boolean) {
  if (isHoliday && hours.closedOnHolidays) return false;
  const parts = Object.fromEntries(jstParts.formatToParts(now).map((p) => [p.type, p.value]));
  const day = hours.days[parts.weekday.toLowerCase().slice(0, 3) as Weekday];
  if (!day?.open) return false;
  const hhmm = `${parts.hour}:${parts.minute}`;
  return hhmm >= day.start && hhmm < day.end;
}
