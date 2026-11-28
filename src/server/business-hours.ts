import "server-only";
import holidayJp from "@holiday-jp/holiday_jp";
import { isWithinBusinessHours, parseBusinessHours, type BusinessHours } from "@/lib/business-hours";
import { jstDateString } from "@/lib/entry/datetime";
import { createAdminClient } from "@/lib/supabase/admin";

export async function loadBusinessHours(): Promise<BusinessHours> {
  const { data, error } = await createAdminClient()
    .from("app_settings")
    .select("value")
    .eq("key", "business_hours")
    .maybeSingle<{ value: unknown }>();
  if (error) console.error(error);
  return parseBusinessHours(data?.value);
}

/** いまが営業時間内か（日本の祝日も考慮） */
export function isOpenNow(hours: BusinessHours, now: Date = new Date()) {
  return isWithinBusinessHours(hours, now, holidayJp.isHoliday(jstDateString(now)));
}

/** その日（JST）の祝日名。祝日でなければ null */
export function holidayName(now: Date = new Date()) {
  const key = jstDateString(now) as keyof typeof holidayJp.holidays;
  return holidayJp.holidays[key]?.name ?? null;
}
