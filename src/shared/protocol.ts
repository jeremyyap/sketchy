// Types shared by the Worker and the browser.

/** A real image post: the prompt a player draws, and the photo revealed afterwards. */
export type Post = {
  id: string;
  title: string;
  /** Where the post came from, e.g. "pics@lemmy.world": the id of its source. */
  source: string;
  imageUrl: string;
  /** Link back to the post, shown on the reveal for credit. */
  link: string;
};

/**
 * One pen stroke. Coordinates are on a 0–1000 square and flattened as
 * [x0, y0, x1, y1, ...] so a sketch stays small on the wire.
 */
export type Stroke = { c: number; w: number; p: number[] };

export const PEN_COLORS = ["#1f1d2b", "#e5484d", "#2f6fe4", "#2a9d5c"] as const;
export const PEN_WIDTHS = [7, 18] as const;

export type Phase = "lobby" | "drawing" | "writing" | "voting" | "reveal" | "final";

export type Role = "host" | "player";

export type ClientMessage =
  | { t: "hello"; role: "host" }
  | { t: "hello"; role: "player"; name: string }
  | { t: "start" }
  | { t: "pick"; post: string }
  | { t: "sketch"; strokes: Stroke[] }
  | { t: "fake"; text: string }
  | { t: "vote"; option: string }
  | { t: "next" }
  | { t: "again" };

export type ServerMessage = { t: "view"; view: View } | { t: "error"; message: string };

export type PlayerSummary = {
  id: string;
  name: string;
  score: number;
  connected: boolean;
  /** Has finished what the current phase asks of them. */
  done: boolean;
  /** Takes part in the current phase (false for the artist while others write and vote). */
  active: boolean;
};

export type RevealOption = {
  id: string;
  text: string;
  kind: "real" | "fake" | "decoy";
  authors: string[];
  voters: string[];
};

/** What one client is allowed to see. Built fresh for each connection. */
export type View = {
  code: string;
  phase: Phase;
  you: { id: string; role: Role; joined: boolean };
  players: PlayerSummary[];
  minPlayers: number;
  maxPlayers: number;
  /** Epoch ms when the phase ends, or null if it waits on the host. */
  deadline: number | null;
  serverNow: number;
  /** Titles you can choose to draw (players only, during drawing). */
  choices?: { id: string; title: string; source: string }[];
  /** The title you picked to draw. */
  prompt?: { title: string; source: string };
  submitted?: boolean;
  /** The sketch being guessed (writing, voting, reveal). */
  artwork?: {
    number: number;
    total: number;
    artistId: string;
    artistName: string;
    source: string;
    strokes: Stroke[];
    /** Other posts from the same source that the artist didn't pick, for writers to match their voice. */
    references: { title: string; imageUrl: string }[];
  };
  yourFake?: string;
  options?: { id: string; text: string; yours: boolean }[];
  yourVote?: string;
  reveal?: {
    post: Post;
    options: RevealOption[];
    /** Points each player earned this round, by player id. */
    points: Record<string, number>;
  };
};
