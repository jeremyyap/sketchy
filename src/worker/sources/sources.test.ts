import { describe, expect, it } from "vitest";
import { fetchBatches, type Source } from "./index";

function source(id: string, outcome: "ok" | "empty" | "fail"): Source & { calls: number } {
  const s = {
    id,
    calls: 0,
    async fetchPosts() {
      s.calls++;
      if (outcome === "fail") throw new Error("down");
      if (outcome === "empty") return [];
      return [{ id: `${id}/1`, title: `${id} title here`, source: id, imageUrl: "https://x/1.jpg", link: "https://x/1" }];
    },
  };
  return s;
}

describe("fetchBatches", () => {
  it("only fetches as many sources as there are players", async () => {
    const sources = ["a", "b", "c", "d", "e"].map((id) => source(id, "ok"));
    const batches = await fetchBatches(3, sources);
    expect(batches).toHaveLength(3);
    expect(sources.reduce((n, s) => n + s.calls, 0)).toBe(3);
  });

  it("replaces sources that fail or come back empty", async () => {
    const sources = [source("ok1", "ok"), source("down", "fail"), source("empty", "empty"), source("ok2", "ok")];
    const batches = await fetchBatches(2, sources);
    expect(batches.map((b) => b.source).sort()).toEqual(["ok1", "ok2"]);
  });

  it("returns nothing when every source fails", async () => {
    expect(await fetchBatches(3, [source("a", "fail"), source("b", "empty")])).toEqual([]);
  });
});
