// テスト用のログイン（d1TestUsers.ts）が使う、Vite の書き方の型
declare module "*?inline" {
  const dataUrl: string;
  export default dataUrl;
}
interface ImportMeta {
  readonly env: { readonly DEV: boolean };
}
