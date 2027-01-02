import { later } from "../lib/later";

// 送る画面は持ち主だけが使う。友達の画面の JS に入れない
export const SendFilter = later(() => import("./SendFilter").then((m) => m.SendFilter));
