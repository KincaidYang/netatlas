import { afterEach, describe, expect, it, vi } from "vitest";
import { AtlasClient, isFinished } from "../src/atlas";

afterEach(() => vi.unstubAllGlobals());

/** An Atlas that holds `total` anchors and serves them 500 to a page. */
function atlasWith(total: number, failPage?: number) {
  const all = Array.from({ length: total }, (_, i) => ({ id: i + 1, fqdn: `a${i + 1}`, is_disabled: i % 3 === 0 }));
  vi.stubGlobal("fetch", async (url: string) => {
    const page = Number(new URL(url).searchParams.get("page") ?? 1);
    if (page === failPage) return new Response("nope", { status: 500 });
    return Response.json({ count: total, results: all.slice((page - 1) * 500, page * 500) });
  });
  return all.filter((a) => !a.is_disabled).map((a) => a.id);
}

describe("getAnchors", () => {
  it("reads every page, not the first 500", async () => {
    const live = atlasWith(1872);
    const got = await new AtlasClient().getAnchors();
    expect(got.map((a) => a.id)).toEqual(live);
  });

  it("fails rather than returning a list that is quietly short", async () => {
    atlasWith(1872, 3);
    await expect(new AtlasClient().getAnchors()).rejects.toThrow(/failed \(500\)/);
  });
});

describe("isFinished", () => {
  // Names and ids as the live API returned them on 2026-12-26.
  it.each([
    [4, "Stopped"],
    [5, "Forced to Stop"],
    [6, "No suitable probes"],
    [7, "Failed"],
    [8, "Scheduling denied"],
  ])("%i %s is an ending", (id, name) => expect(isFinished({ id, name })).toBe(true));

  it.each([
    [0, "Specified"],
    [1, "Scheduled"],
    [2, "Ongoing"],
  ])("%i %s is not", (id, name) => expect(isFinished({ id, name })).toBe(false));

  it("does not call an unknown status finished", () => expect(isFinished(undefined)).toBe(false));
});
