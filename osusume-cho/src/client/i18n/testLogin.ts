// 開発サーバーのテスト用ログインの文言。辞書（ja.ts / en.ts）に入れるとビルドにも入るので、分けてある
import type { Lang } from ".";

export const testLoginText: Record<Lang, { title: string; user: (n: number) => string }> = {
  ja: { title: "テスト用のログイン（開発中だけ）", user: (n) => `テスト用: ユーザー${n}` },
  en: { title: "Test sign-in (development only)", user: (n) => `Test: User ${n}` },
};
