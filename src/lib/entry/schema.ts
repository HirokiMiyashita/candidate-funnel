import { z } from "zod";
import { interviewDateRange, interviewTimeSlots } from "./constants";
import { isValidDateString, jstDateString } from "./datetime";

/** フォームの入力チェックの部品（ブラウザとサーバーで共用） */

/** 全角数字・ハイフン・空白・+81 を正規化して数字のみにする */
export function normalizePhone(value: string): string {
  const halfWidth = value
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/＋/g, "+")
    .trim();
  return halfWidth.replace(/^\+81[\s-]*/, "0").replace(/\D/g, "");
}

const MIN_AGE = 15;

export function isValidBirthDate(value: string) {
  if (!isValidDateString(value)) return false;
  const today = jstDateString(new Date());
  const latest = `${Number(today.slice(0, 4)) - MIN_AGE}${today.slice(4)}`;
  return value >= "1900-01-01" && value <= latest;
}

const timeSlots = new Set(interviewTimeSlots());

export function isSelectableInterviewSlot(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}):00\+09:00$/.exec(value);
  if (!match) return false;
  const [, date, time] = match;
  if (!isValidDateString(date) || !timeSlots.has(time)) return false;
  const { min, max } = interviewDateRange();
  return date >= min && date <= max;
}

const optionalText = (max: number) => z.string().trim().max(max).optional();

/** 流入元（広告・SNS のパラメータなど） */
export const attributionSchema = z.object({
  utmSource: optionalText(255),
  utmMedium: optionalText(255),
  utmCampaign: optionalText(255),
  utmTerm: optionalText(255),
  utmContent: optionalText(255),
  gclid: optionalText(255),
  fbclid: optionalText(255),
  referrer: optionalText(2000),
  landingUrl: optionalText(2000),
});

export type Attribution = z.infer<typeof attributionSchema>;
