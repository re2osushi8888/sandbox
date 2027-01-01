// Google マップのリンクとして受け付ける https のホスト。入力の検証と、リダイレクトを辿る前の確認で同じ判定を使う
const GOOGLE_DOMAINS = ["google.com", "google.co.jp"];
const GOOGLE_EXACT_HOSTS = ["maps.app.goo.gl", "goo.gl"];

export function isAllowedGoogleUrl(url: URL): boolean {
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return (
    GOOGLE_EXACT_HOSTS.includes(host) ||
    GOOGLE_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`))
  );
}

/** ログインや同意の画面。ここへ飛ばされたら中身は読めないので「見つからない」として扱う */
export function isGoogleGatePage(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return /^(accounts|consent|myaccount)\./.test(host) || url.pathname.startsWith("/sorry");
}

interface MapsUrlSource {
  google_url: string | null;
  name: string;
  lat: number | null;
  lon: number | null;
}

/** Google マップのリンク。登録されていなければ店名（と座標）から作る */
export function mapsUrlOf({ google_url, name, lat, lon }: MapsUrlSource): string {
  if (google_url) return google_url;
  const encoded = encodeURIComponent(name);
  return lat !== null && lon !== null
    ? `https://www.google.com/maps/search/${encoded}/@${lat},${lon},17z`
    : `https://www.google.com/maps/search/?api=1&query=${encoded}`;
}
