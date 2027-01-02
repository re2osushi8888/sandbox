import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertSafeDir, isScratchOnRealData } from "./data-dir.ts";

describe("assertSafeDir", () => {
  it("消してはいけない場所と、空・相対のパスは使わない", () => {
    for (const bad of ["", "/", "/Users", os.homedir(), path.dirname(os.homedir()), "relative/dir", "/tmp", "/a/b'c/d"]) {
      expect(() => assertSafeDir(bad), bad).toThrow();
    }
  });

  it("ホームの中の深い場所は使える", () => {
    const dir = path.join(os.homedir(), "Library", "Application Support", "osusume-cho");
    expect(assertSafeDir(dir)).toBe(dir);
  });
});

describe("isScratchOnRealData", () => {
  const real = "/Users/someone/Library/Application Support/osusume-cho";
  const check = (root: string, dir: string) => isScratchOnRealData(root, dir, real, ["/tmp", "/var/folders"]);

  it("一時の場所の写しが本物を指したら止める", () => {
    for (const root of ["/tmp/copy", "/private/tmp/a/b", "/var/folders/xy/T/copy", "/tmp"]) {
      expect(check(root, real), root).toBe(true);
    }
    expect(check("/tmp/copy", `${real}/state`)).toBe(true);
    expect(check("/tmp/copy", `${real.toUpperCase()}/`)).toBe(true);
    expect(check("/tmp/copy", `/tmp/../..${real}`)).toBe(true);
  });

  it("本物ではない置き場や、一時でない場所のプロジェクトは通す", () => {
    expect(check("/tmp/copy", "/private/tmp/scratch-data")).toBe(false);
    expect(check("/tmp/copy", `${real}-test`)).toBe(false);
    expect(check("/Users/someone/repos/sandbox", real)).toBe(false);
    expect(check("/tmpfoo/copy", real)).toBe(false);
  });
});
