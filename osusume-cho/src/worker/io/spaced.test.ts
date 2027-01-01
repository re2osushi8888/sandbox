import { describe, expect, it, vi } from "vitest";
import type { Fetcher } from "../ports/system";
import { spaced } from "./spaced";

describe("Nominatim へは1秒に1回まで", () => {
  it("spaces calls to the guarded host apart, in order, and leaves other hosts alone", async () => {
    const starts: [string, number][] = [];
    const inner: Fetcher = async (input) => {
      starts.push([new URL(String(input)).host, Date.now()]);
      return new Response("ok");
    };
    const polite = spaced(inner, "slow.example", 80);

    await Promise.all([
      polite("https://slow.example/1"),
      polite("https://slow.example/2"),
      polite("https://slow.example/3"),
      polite("https://fast.example/x"),
    ]);

    const slow = starts.filter(([host]) => host === "slow.example").map(([, at]) => at);
    expect(slow).toHaveLength(3);
    expect(slow[1]! - slow[0]!).toBeGreaterThanOrEqual(75);
    expect(slow[2]! - slow[1]!).toBeGreaterThanOrEqual(75);
    const fast = starts.find(([host]) => host === "fast.example")![1];
    expect(fast).toBeLessThan(slow[1]!);
  });

  it("defaults to a gap longer than one second", async () => {
    vi.useFakeTimers();
    try {
      const calls: number[] = [];
      const polite = spaced(async () => {
        calls.push(Date.now());
        return new Response("ok");
      });
      void polite("https://nominatim.openstreetmap.org/search?q=a");
      void polite("https://nominatim.openstreetmap.org/search?q=b");
      await vi.advanceTimersByTimeAsync(1200);
      expect(calls).toHaveLength(2);
      expect(calls[1]! - calls[0]!).toBeGreaterThanOrEqual(1000);
    } finally {
      vi.useRealTimers();
    }
  });
});
