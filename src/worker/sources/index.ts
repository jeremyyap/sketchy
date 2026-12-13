import { shuffle } from "../../shared/game";
import { LEMMY_COMMUNITIES, lemmyCommunity } from "./lemmy";
import type { Batch, Source } from "./source";

export type { Batch, Source } from "./source";

/** Every source a game can draw from. Add new sources here. */
export const SOURCES: Source[] = [...LEMMY_COMMUNITIES.map(lemmyCommunity)];

/**
 * Fetch a different source for each player, in parallel. A source that fails
 * or comes back empty is replaced by the next unused one, so a game only fails
 * to start when every source does. Fewer players than sources means fewer
 * fetches; more players than sources means some share a source.
 */
export async function fetchBatches(players: number, sources: Source[] = SOURCES): Promise<Batch[]> {
  const order = shuffle(sources, Math.random);
  const wanted = Math.min(players, order.length);
  const batches: Batch[] = [];
  let next = 0;

  while (batches.length < wanted && next < order.length) {
    const round = order.slice(next, next + wanted - batches.length);
    next += round.length;
    const results = await Promise.allSettled(round.map((source) => source.fetchPosts()));
    results.forEach((result, i) => {
      if (result.status === "fulfilled" && result.value.length > 0) {
        batches.push({ source: round[i].id, posts: result.value });
      } else {
        console.warn(`Source ${round[i].id} unavailable:`, result.status === "rejected" ? result.reason : "no posts");
      }
    });
  }
  return batches;
}
