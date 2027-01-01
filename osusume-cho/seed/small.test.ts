import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { makeSmall } from "./small.ts";

const work = mkdtempSync(path.join(tmpdir(), "osusume-small-test-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

const size = (file: string) => [...execFileSync("sips", ["-g", "pixelWidth", "-g", "pixelHeight", file], { encoding: "utf8" }).matchAll(/pixel(?:Width|Height): (\d+)/g)].map((m) => Number(m[1]));

/** 見本の写真から、指定の大きさの JPEG を作る */
function photo(width: number, height: number): string {
  const file = path.join(work, `${width}x${height}.jpg`);
  execFileSync("sips", ["-z", String(height), String(width), path.join(import.meta.dirname, "photos", "odaiba-1.jpg"), "--out", file], { stdio: "ignore" });
  return file;
}

// sips は macOS だけにある
describe.skipIf(process.platform !== "darwin")("makeSmall", () => {
  it.each([
    [1200, 800, [640, 426]],
    [12, 8, [12, 8]],
  ])("%ix%i の写真は、長辺 640px まで縮め、拡大はしない", (width, height, expected) => {
    const to = path.join(work, "small.jpg");
    makeSmall(photo(width, height), to);
    expect(size(to)).toEqual(expected);
  });
});
