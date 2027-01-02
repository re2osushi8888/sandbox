import { describe, expect, it } from "vitest";
import { inviteIn, inviteLabel, withInvite } from "./invite";

describe("リストのリンクに付ける招待", () => {
  it("goes after #, and is read back only in that form", () => {
    const token = "a".repeat(32);
    const url = new URL(withInvite("https://example.com/l/abc", token));
    expect(url.pathname + url.search).toBe("/l/abc");
    expect(inviteIn(url.hash)).toBe(token);
    for (const bad of ["", "#", "#invite=", "#invite=short", `#invite=${token}&x=1`, `#invite=${token}/..`, `#x=${token}`]) expect(inviteIn(bad), bad).toBeNull();
  });

  it("cuts a long list name to 40 characters without breaking an emoji", () => {
    expect(inviteLabel("散歩")).toBe("散歩");
    expect(inviteLabel("🍜".repeat(41))).toBe("🍜".repeat(40));
  });
});
