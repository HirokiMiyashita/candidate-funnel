/** LINE の会話処理で使う型（LINE の API の形式に依存しない、アプリ内部の表現） */

/** awaiting_form: フォーム未回答 / answered: 回答済み */
export type LineState = "awaiting_form" | "answered";

/** LINE から届いた出来事（form_submitted はフォームの保存時にアプリ側から発生させる） */
export type FlowInput =
  | { kind: "follow" }
  | { kind: "unfollow" }
  | { kind: "text"; text: string; message?: IncomingLineMessage }
  | { kind: "postback"; data: string }
  /** first: 初めての回答か（回答の変更ではお礼を送らない） */
  | { kind: "form_submitted"; first: boolean };

/** フォームを開くパネル（LINE の Flex Message）。内容は管理画面で編集 */
export type FormPanel = {
  /** 通知・トーク一覧に出る文 */
  altText: string;
  /** 上部の画像（https の URL。空なら画像なし） */
  imageUrl: string;
  title: string;
  body: string;
  buttonLabel: string;
};

export type OutMessage = { type: "text"; text: string } | ({ type: "form_panel"; uri: string } & FormPanel);

/** ユーザーから届いたメッセージ（トークの記録用） */
export type IncomingLineMessage = {
  /** LINE のメッセージ ID */
  id: string;
  /** text / sticker / image など */
  type: string;
  text?: string;
  /** 既読を付けるためのトークン（届かないこともある） */
  markAsReadToken?: string;
};
