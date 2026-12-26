import type { AtlasClient, ProbeSelectionGroup } from "./atlas";
import type { AtlasParticipationRequest } from "./types";

/**
 * What was requested of a measurement, read from Atlas once instead of on
 * every poll.
 *
 * `participation-requests` is the slow, flaky read: on 2026-12-26 it hung for
 * eleven seconds before a 500 on roughly four calls in ten, while the status
 * and the results came back in under two. A result page asks for all three
 * every few seconds, yet this one is fixed when the measurement is created.
 *
 * Atlas remains the record. This is an edge cache of its public answer, with
 * nothing in it that cannot be read again, so losing it costs one request.
 */

/** Finite because an owner can still add probes to a measurement of their own. */
const TTL_SEC = 60 * 60;

/** On our own origin: the Cache API is not meant for other people's hostnames. */
const keyFor = (origin: string, id: number): Request => new Request(`${origin}/_cache/participation/${id}`);

async function store(origin: string, id: number, requests: AtlasParticipationRequest[]): Promise<void> {
  // Never an empty list: Atlas answers a 404 that way, and holding on to it
  // would show a real measurement as having asked for nothing.
  if (requests.length === 0) return;
  try {
    await caches.default.put(
      keyFor(origin, id),
      Response.json(requests, { headers: { "Cache-Control": `public, max-age=${TTL_SEC}` } }),
    );
  } catch {
    /* only an optimisation; the next reader asks Atlas */
  }
}

/** Record the selection we just sent, so the first poll need not ask for it back. */
export const rememberSelection = (origin: string, id: number, probes: ProbeSelectionGroup[]): Promise<void> =>
  store(
    origin,
    id,
    probes.map((p) => ({
      action: "add",
      type: p.type,
      value: String(p.value),
      requested: p.requested,
      tags_include: null,
      tags_exclude: null,
    })),
  );

export async function participationOf(
  client: Pick<AtlasClient, "getParticipationRequests">,
  id: number,
  origin: string,
): Promise<AtlasParticipationRequest[]> {
  const hit = await caches.default.match(keyFor(origin, id)).catch(() => undefined);
  if (hit) return hit.json<AtlasParticipationRequest[]>();
  const requests = await client.getParticipationRequests(id);
  await store(origin, id, requests);
  return requests;
}
