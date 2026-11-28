/** 登録者の表示名: 氏名 → LINE の表示名 → 名前なし */
export function candidateName(c: { fullName: string | null; lineDisplayName?: string | null }) {
  return c.fullName ?? (c.lineDisplayName ? `${c.lineDisplayName}（LINE）` : "名前未登録");
}
