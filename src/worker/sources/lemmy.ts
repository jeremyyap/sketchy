// Lemmy photo communities. Each community counts as its own source.

import type { Post } from "../../shared/protocol";
import { cleanTitle, isDrawable } from "../../shared/titles";
import type { Source } from "./source";

const API = "https://lemmy.world/api/v3/post/list";
const USER_AGENT = "Sketchy party game (+https://github.com/jeremyyap/sketchy)";
const IMAGE_EXT = /\.(jpe?g|png|webp)(\?.*)?$/i;
/** Cloudflare keeps each community's response this long, so rematches don't hit Lemmy again. */
const CACHE_SECONDS = 60 * 60;

/** Communities with plenty of photo posts that have descriptive titles. */
export const LEMMY_COMMUNITIES = [
  "pics@lemmy.world",
  "aww@lemmy.world",
  "cat@lemmy.world",
  "dogs@lemmy.world",
  "birding@lemmy.world",
  "photography@lemmy.world",
  "mildlyinteresting@lemmy.world",
  "mildlyinfuriating@lemmy.world",
  "foodporn@lemmy.world",
  "gardening@lemmy.world",
];

export type LemmyPostView = {
  post: {
    name: string;
    url?: string;
    url_content_type?: string;
    ap_id: string;
    nsfw: boolean;
    deleted: boolean;
    removed: boolean;
  };
};

/** Turn one Lemmy post into a prompt, or null if it isn't a usable image post. */
export function toPost(view: LemmyPostView, source: string): Post | null {
  const { post } = view;
  if (post.nsfw || post.deleted || post.removed || !post.url) return null;
  const type = post.url_content_type ?? "";
  const isImage = type ? /^image\/(jpeg|png|webp)$/.test(type) : IMAGE_EXT.test(post.url);
  if (!isImage || !post.url.startsWith("https://")) return null;
  if (!isDrawable(post.name)) return null;
  return { id: post.ap_id, title: cleanTitle(post.name), source, imageUrl: post.url, link: post.ap_id };
}

export function lemmyCommunity(community: string): Source {
  return {
    id: community,
    async fetchPosts() {
      const url = `${API}?community_name=${encodeURIComponent(community)}&sort=TopMonth&limit=50`;
      const response = await fetch(url, {
        headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(4000),
        cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = (await response.json()) as { posts?: LemmyPostView[] };
      return (body.posts ?? []).flatMap((view) => toPost(view, community) ?? []);
    },
  };
}
