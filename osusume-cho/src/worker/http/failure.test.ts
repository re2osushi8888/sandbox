import { describe, expect, it } from "vitest";
import { insertKey, jsonOf, makeCall, resetStorage, send } from "../testing/helpers";

resetStorage();
const call = makeCall();
const EN = { "X-Osusume-Lang": "en" };
const errorOf = async (res: Promise<Response>) => (await jsonOf<{ error: string }>(await res)).error;

describe("失敗の文の言語", () => {
  const noName = (headers?: Record<string, string>) => errorOf(send(call, "POST", "/api/owner/friends", { name: "" }, headers));

  it("answers in English only when the client asks for it", async () => {
    expect(await noName(EN)).toBe("Please enter your friend’s name");
    expect(await noName()).toBe("友達の名前を入力してください");
  });

  it("ignores Accept-Language and unknown languages", async () => {
    expect(await noName({ "Accept-Language": "en-US" })).toBe("友達の名前を入力してください");
    expect(await noName({ "X-Osusume-Lang": "fr" })).toBe("友達の名前を入力してください");
  });

  it("fills in the same limits and things in English", async () => {
    expect(await errorOf(send(call, "POST", "/api/owner/lists", { name: "a".repeat(41), placeIds: [] }, EN))).toBe("The list name can be up to 40 characters");
    expect(await errorOf(send(call, "PATCH", "/api/owner/lists/nope", { name: "a" }, EN))).toBe("This list can’t be found");
    expect(await errorOf(send(call, "POST", "/api/owner/invitations", { name: "a".repeat(41) }, EN))).toBe("The note can be up to 40 characters");
    expect(await errorOf(send(call, "DELETE", "/api/owner/invitations/nope", undefined, EN))).toBe("This invitation can’t be found");
    expect(await errorOf(send(call, "POST", "/api/owner/places/copies", { placeId: "x" }, EN))).toBe("The link is required");
  });

  it("keeps the codes the client reads the same in both languages", async () => {
    for (const headers of [EN, {}]) {
      expect(await errorOf(makeCall(undefined, null)("/api/owner/me", { headers }))).toBe("login_required");
      expect(await errorOf(call("/api/b/unknown/book", { headers }))).toBe("not_found");
    }
  });

  it("keeps MCP in Japanese", async () => {
    const res = await send(call, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_places", arguments: { x: 1 } } }, { ...EN, Authorization: `Bearer ${await insertKey()}` });
    expect((await jsonOf(res)).result.content[0].text).toBe("「x」は指定できません");
  });
});
