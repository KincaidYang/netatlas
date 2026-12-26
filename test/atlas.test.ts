import { afterEach, describe, expect, it, vi } from "vitest";
import { AtlasClient, isFinished } from "../src/atlas";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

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

describe("retrying", () => {
  /** Answers with each status in turn, then keeps repeating the last one. */
  function atlasAnswering(...statuses: Array<number | "network">) {
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
      const s = statuses[Math.min(seen.length, statuses.length - 1)];
      seen.push(init?.method ?? "GET");
      if (s === "network") throw new TypeError("fetch failed");
      return Response.json({ id: 7, results: [], measurements: [7] }, { status: s });
    });
    return seen;
  }

  it.each([[500], [503], ["network" as const]])("reads again after %s", async (bad) => {
    const seen = atlasAnswering(bad, 200);
    expect((await new AtlasClient().getMeasurement(7)).id).toBe(7);
    expect(seen).toHaveLength(2);
  });

  it("gives up after two retries and says what failed", async () => {
    const seen = atlasAnswering(500);
    await expect(new AtlasClient().getMeasurement(7)).rejects.toThrow(/failed \(500\)/);
    expect(seen).toHaveLength(3);
  });

  it.each([400, 404, 429])("takes %i as the answer", async (status) => {
    const seen = atlasAnswering(status, 200);
    await expect(new AtlasClient().getMeasurement(7)).rejects.toThrow();
    expect(seen).toHaveLength(1);
  });

  // The one that costs money: a create that failed may still have happened.
  it.each([[500], ["network" as const]])("never sends a create twice after %s", async (bad) => {
    const seen = atlasAnswering(bad, 200);
    await expect(new AtlasClient("k").createMeasurement({}, [])).rejects.toThrow();
    expect(seen).toEqual(["POST"]);
  });
});

describe("a read that hangs", () => {
  /** Hangs until aborted for the first `stuck` calls, then answers. */
  function atlasHanging(stuck: number) {
    const calls = { n: 0 };
    vi.useFakeTimers();
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => {
      if (++calls.n > stuck) return Promise.resolve(Response.json({ id: 7 }));
      return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(init.signal!.reason)));
    });
    return calls;
  }

  it("is abandoned after four seconds and asked again", async () => {
    const calls = atlasHanging(1);
    const got = new AtlasClient().getMeasurement(7);
    await vi.advanceTimersByTimeAsync(3999);
    expect(calls.n).toBe(1);
    await vi.advanceTimersByTimeAsync(1 + 250);
    expect((await got).id).toBe(7);
    expect(calls.n).toBe(2);
  });

  it("ends in a 504 inside 21 seconds when every attempt hangs", async () => {
    const calls = atlasHanging(99);
    const failed = new AtlasClient().getMeasurement(7).catch((e) => e);
    await vi.advanceTimersByTimeAsync(21_000);
    const err = await failed;
    expect(err.status).toBe(504);
    expect(err.message).toContain("timed out");
    expect(calls.n).toBe(3);
  });

  it("does not cut off a slow download that has started", async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      signal = init.signal;
      const body = new ReadableStream({
        start: (c) => void setTimeout(() => (c.enqueue(new TextEncoder().encode('{"id":7}')), c.close()), 30_000),
      });
      return new Response(body);
    });
    const got = new AtlasClient().getMeasurement(7);
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await got).id).toBe(7);
    expect(signal?.aborted).toBe(false);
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
