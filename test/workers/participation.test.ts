import { describe, expect, it } from "vitest";
import type { AtlasClient } from "../../src/atlas";
import { participationOf, rememberSelection } from "../../src/participation";
import { report } from "../../src/routes/probe";
import type { AtlasParticipationRequest } from "../../src/types";

/** Here rather than in the pure suite because it needs a real `caches.default`. */

const ORIGIN = "https://probe.test";
let next = 1000;

const asked = (value: string): AtlasParticipationRequest[] => [
  { action: "add", type: "probes", value, requested: value.split(",").length, tags_include: null, tags_exclude: null },
];

/** Counts how often Atlas is actually asked. */
function atlas(answer: () => AtlasParticipationRequest[]) {
  const calls = { n: 0 };
  return { calls, client: { getParticipationRequests: async () => (calls.n++, answer()) } };
}

describe("participationOf", () => {
  it("asks Atlas once, then answers from the cache", async () => {
    const id = next++;
    const { calls, client } = atlas(() => asked("1,2"));
    expect(await participationOf(client, id, ORIGIN)).toEqual(asked("1,2"));
    expect(await participationOf(client, id, ORIGIN)).toEqual(asked("1,2"));
    expect(calls.n).toBe(1);
  });

  it("keeps measurements apart", async () => {
    const [a, b] = [next++, next++];
    await participationOf(atlas(() => asked("1")).client, a, ORIGIN);
    expect(await participationOf(atlas(() => asked("2")).client, b, ORIGIN)).toEqual(asked("2"));
  });

  it("does not hold on to an empty answer or a failure", async () => {
    const id = next++;
    const failing = {
      getParticipationRequests: async (): Promise<AtlasParticipationRequest[]> => {
        throw new Error("500");
      },
    };
    await expect(participationOf(failing, id, ORIGIN)).rejects.toThrow("500");
    expect(await participationOf(atlas(() => []).client, id, ORIGIN)).toEqual([]);
    expect(await participationOf(atlas(() => asked("3")).client, id, ORIGIN)).toEqual(asked("3"));
  });

  it("renders a measurement we created without asking for its selection", async () => {
    const id = next++;
    await rememberSelection(ORIGIN, id, [
      { type: "probes", value: "11,12", requested: 2 },
      { type: "probes", value: "21", requested: 1 },
    ]);
    const { calls, client } = atlas(() => []);
    const place = { 11: ["CN", 4134], 12: ["CN", 4134], 21: ["HK", 4760] } as const;
    const full = {
      ...client,
      getMeasurement: async () => ({ id, type: "ping", status: { id: 2, name: "Ongoing" } }),
      getResults: async () => [],
      getProbes: async (ids: number[]) =>
        new Map(ids.map((p) => {
          const [country_code, asn_v4] = place[p as keyof typeof place];
          return [p, { id: p, country_code, asn_v4 }];
        })),
    } as unknown as AtlasClient;
    const body = await report(full, id, ORIGIN);
    expect(calls.n).toBe(0);
    expect(Object.fromEntries(body.groups.map((g) => [g.key, g.requested]))).toEqual({ "cn-4134": 2, "hk-4760": 1 });
  });
});
