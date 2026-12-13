import type { Post } from "../../shared/protocol";

export type { Batch } from "../../shared/game";

/**
 * Somewhere prompts come from. Each player in a game draws from a different
 * source when there are enough, and decoys come from the sketch's own source
 * so they read in the same voice.
 */
export type Source = {
  /** Shown with the prompt and the sketch, e.g. "pics@lemmy.world". Also each post's `source`. */
  id: string;
  /** A batch of usable, filtered posts. Rejects or returns [] when the source is unavailable. */
  fetchPosts(): Promise<Post[]>;
};
