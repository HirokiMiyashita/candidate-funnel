/** 広告（utm_source / utm_medium / utm_campaign の組み合わせ）の扱い（ブラウザ・サーバー共用） */
export type CampaignKey = {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

const norm = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export function campaignKey(c: Partial<CampaignKey>) {
  return [norm(c.utmSource), norm(c.utmMedium), norm(c.utmCampaign)].join("|");
}

/** 表示用: "instagram / paid_social / nov" */
export function formatCampaign(c: Partial<CampaignKey>) {
  return [norm(c.utmSource), norm(c.utmMedium), norm(c.utmCampaign)].filter(Boolean).join(" / ") || "広告なし";
}

/** URL のパラメータ用: campaignKey の文字列から元に戻す（"||" = 広告なし） */
export function parseCampaignKey(value: string | undefined | null): CampaignKey | null {
  if (value == null) return null;
  const parts = value.split("|");
  if (parts.length !== 3) return null;
  const [utmSource, utmMedium, utmCampaign] = parts.map((p) => (p ? p : null));
  return { utmSource, utmMedium, utmCampaign };
}
