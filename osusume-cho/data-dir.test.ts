import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { assertSafeDir } from "./data-dir.ts";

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
