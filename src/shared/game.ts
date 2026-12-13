// The rules of Sketchy, with no platform code: the room server feeds actions in
// and sends each client the view this module builds for it.
//
// A game: every player picks one of a few real post titles from their own
// source and sketches it, all at the same time. Then, one sketch at a time, everyone except the artist writes
// a fake title for it, everyone except the artist votes for the title they
// think is real, and the real photo is revealed.

import type { Phase, PlayerSummary, Post, RevealOption, Role, Stroke, View } from "./protocol";
import { PEN_COLORS, PEN_WIDTHS } from "./protocol";
import { tidy, tooSimilar, normalize } from "./text";

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 10;
export const MIN_OPTIONS = 4;
export const MAX_DECOYS = 2;
/** Titles a player chooses between before drawing. The ones not picked are shown to writers as references. */
export const CHOICES = 3;

export const DURATIONS = {
  drawing: 75_000,
  writing: 60_000,
  voting: 30_000,
  reveal: 25_000,
} as const;

/** Time after a deadline the server still waits, so a phone's last-second submit counts. */
export const GRACE_MS = 2_500;

export const POINTS = {
  /** You voted for the real title. */
  correct: 1000,
  /** Each player who voted for your fake. */
  fooled: 500,
  /** Each player who found the real title from your sketch. */
  artist: 500,
} as const;

const MAX_NAME = 16;
const MAX_FAKE = 100;
const MAX_STROKES = 500;
const MAX_POINTS = 16_000;

export type Player = { id: string; name: string; score: number; connected: boolean };

/** Posts fetched from one source for one game, in the order the room wants sources dealt. */
export type Batch = { source: string; posts: Post[] };

type Artwork = {
  artistId: string;
  post: Post;
  /** The titles the artist didn't pick: shown around the sketch so writers get the source's voice. */
  references: Post[];
  strokes: Stroke[];
};
type Option = { id: string; text: string; kind: "real" | "fake" | "decoy"; authorIds: string[] };

export type GameState = {
  code: string;
  phase: Phase;
  players: Player[];
  deadline: number | null;
  /** Titles each player can choose to draw, by player id. All from one source when it can. */
  choices: Record<string, Post[]>;
  /** The post each player picked, by player id. */
  picks: Record<string, string>;
  sketches: Record<string, Stroke[]>;
  artworks: Artwork[];
  index: number;
  fakes: Record<string, string>;
  options: Option[];
  votes: Record<string, string>;
  /** Points earned in the last reveal, by player id. */
  points: Record<string, number>;
  /** Posts fetched for this game but not given to anyone: real titles used as decoys. */
  spare: Post[];
  /** Posts already played in this room, so a rematch gets new ones. */
  usedPostIds: string[];
};

export type Action =
  | { type: "join"; id: string; name: string }
  | { type: "connect"; id: string }
  | { type: "disconnect"; id: string }
  | { type: "start"; batches: Batch[] }
  | { type: "pick"; id: string; post: string }
  | { type: "sketch"; id: string; strokes: unknown }
  | { type: "fake"; id: string; text: string }
  | { type: "vote"; id: string; option: string }
  | { type: "next" }
  | { type: "again" }
  | { type: "tick" };

export type Context = { now: number; random: () => number };

/** A move the rules don't allow; the message is shown to the player who made it. */
export class RuleError extends Error {}

export function newGame(code: string): GameState {
  return {
    code,
    phase: "lobby",
    players: [],
    deadline: null,
    choices: {},
    picks: {},
    sketches: {},
    artworks: [],
    index: 0,
    fakes: {},
    options: [],
    votes: {},
    points: {},
    spare: [],
    usedPostIds: [],
  };
}

export function shuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** When the room should next call tick, or null if nothing is timed. */
export function alarmAt(state: GameState): number | null {
  if (state.deadline === null) return null;
  return state.phase === "reveal" ? state.deadline : state.deadline + GRACE_MS;
}

export function reduce(previous: GameState, action: Action, ctx: Context): GameState {
  const state = structuredClone(previous);
  switch (action.type) {
    case "join":
      join(state, action.id, action.name);
      break;
    case "connect": {
      const player = find(state, action.id);
      if (player) player.connected = true;
      break;
    }
    case "disconnect": {
      if (state.phase === "lobby") {
        state.players = state.players.filter((p) => p.id !== action.id);
      } else {
        const player = find(state, action.id);
        if (player) player.connected = false;
        advanceIfEveryoneIsDone(state, ctx);
      }
      break;
    }
    case "start":
      start(state, action.batches, ctx);
      break;
    case "pick":
      pick(state, action.id, action.post);
      break;
    case "sketch":
      submitSketch(state, action.id, action.strokes);
      advanceIfEveryoneIsDone(state, ctx);
      break;
    case "fake":
      submitFake(state, action.id, action.text);
      advanceIfEveryoneIsDone(state, ctx);
      break;
    case "vote":
      submitVote(state, action.id, action.option);
      advanceIfEveryoneIsDone(state, ctx);
      break;
    case "next":
      if (state.phase !== "reveal") throw new RuleError("Nothing to skip right now.");
      advance(state, ctx);
      break;
    case "again":
      if (state.phase !== "final") throw new RuleError("The game isn't over yet.");
      backToLobby(state);
      break;
    case "tick":
      if (state.deadline !== null && ctx.now >= (alarmAt(state) ?? Infinity)) advance(state, ctx);
      break;
  }
  return state;
}

function find(state: GameState, id: string): Player | undefined {
  return state.players.find((p) => p.id === id);
}

function join(state: GameState, id: string, rawName: string) {
  const existing = find(state, id);
  const name = tidy(rawName).slice(0, MAX_NAME);
  if (existing) {
    existing.connected = true;
    if (state.phase === "lobby" && name) existing.name = name;
    return;
  }
  if (state.phase !== "lobby") throw new RuleError("This game has already started. Join the next one!");
  if (!name) throw new RuleError("Enter a name to join.");
  if (state.players.length >= MAX_PLAYERS) throw new RuleError("This room is full.");
  if (state.players.some((p) => normalize(p.name) === normalize(name))) {
    throw new RuleError("Someone in this room already has that name.");
  }
  state.players.push({ id, name, score: 0, connected: true });
}

/** Throws unless the game can start with this many players. The room checks before fetching. */
export function assertCanStart(state: GameState) {
  if (state.phase !== "lobby") throw new RuleError("The game has already started.");
  const players = state.players.filter((p) => p.connected).length;
  if (players < MIN_PLAYERS) throw new RuleError(`You need at least ${MIN_PLAYERS} players.`);
}

function start(state: GameState, batches: Batch[], ctx: Context) {
  assertCanStart(state);
  const players = shuffle(
    state.players.filter((p) => p.connected),
    ctx.random,
  );

  // Each source's unplayed posts, in random order, one title at most once.
  const seen = new Set<string>();
  const decks = batches
    .map((b) =>
      shuffle(b.posts, ctx.random).filter((post) => {
        const key = normalize(post.title);
        if (state.usedPostIds.includes(post.id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      }),
    )
    .filter((deck) => deck.length > 0);
  if (decks.length === 0) throw new RuleError("Couldn't reach any prompt sources. Try again in a moment.");

  // Deal one title each, round-robin, so players get different sources while
  // there are enough. Then top everyone up to CHOICES from their own source,
  // so the titles they don't pick read in the same voice as the one they do.
  const choices: Record<string, Post[]> = {};
  const deckOf: Record<string, Post[]> = {};
  players.forEach((player, i) => {
    for (let k = 0; k < decks.length; k++) {
      const deck = decks[(i + k) % decks.length];
      const post = deck.shift();
      if (post) {
        choices[player.id] = [post];
        deckOf[player.id] = deck;
        return;
      }
    }
  });
  if (Object.keys(choices).length < players.length) {
    throw new RuleError("Not enough posts to play right now. Try again in a moment.");
  }
  for (let round = 1; round < CHOICES; round++) {
    for (const player of players) {
      const post = deckOf[player.id].shift();
      if (post) choices[player.id].push(post);
    }
  }

  state.players = state.players.filter((p) => p.connected).map((p) => ({ ...p, score: 0 }));
  state.choices = choices;
  // With only one title there's nothing to choose.
  state.picks = Object.fromEntries(
    Object.entries(choices)
      .filter(([, posts]) => posts.length === 1)
      .map(([id, posts]) => [id, posts[0].id]),
  );
  // Leftovers become decoys. Every dealt title is used up: the unpicked ones are shown to everyone.
  state.spare = decks.flat();
  state.usedPostIds.push(...Object.values(choices).flat().map((p) => p.id));
  state.sketches = {};
  state.artworks = [];
  state.index = 0;
  state.phase = "drawing";
  state.deadline = ctx.now + DURATIONS.drawing;
}

function pickedPost(state: GameState, id: string): Post | undefined {
  return state.choices[id]?.find((p) => p.id === state.picks[id]);
}

function pick(state: GameState, id: string, postId: string) {
  if (state.phase !== "drawing") throw new RuleError("Drawing time is over.");
  if (!state.choices[id]) throw new RuleError("You're not drawing in this game.");
  if (state.picks[id]) throw new RuleError("You've already picked a title.");
  if (!state.choices[id].some((p) => p.id === postId)) throw new RuleError("That title isn't one of your choices.");
  state.picks[id] = postId;
}

function submitSketch(state: GameState, id: string, raw: unknown) {
  if (state.phase !== "drawing") throw new RuleError("Drawing time is over.");
  if (!state.choices[id]) throw new RuleError("You're not drawing in this game.");
  if (!state.picks[id]) throw new RuleError("Pick a title to draw first.");
  state.sketches[id] = cleanStrokes(raw);
}

/** Validate a sketch from a client and round its points onto the 0–1000 grid. */
export function cleanStrokes(raw: unknown): Stroke[] {
  if (!Array.isArray(raw) || raw.length > MAX_STROKES) throw new RuleError("That sketch couldn't be sent.");
  let total = 0;
  return raw.map((s): Stroke => {
    const stroke = s as Partial<Stroke>;
    if (
      !stroke ||
      !Number.isInteger(stroke.c) ||
      !Number.isInteger(stroke.w) ||
      stroke.c! < 0 ||
      stroke.c! >= PEN_COLORS.length ||
      stroke.w! < 0 ||
      stroke.w! >= PEN_WIDTHS.length ||
      !Array.isArray(stroke.p) ||
      stroke.p.length < 2 ||
      stroke.p.length % 2 !== 0
    ) {
      throw new RuleError("That sketch couldn't be sent.");
    }
    total += stroke.p.length;
    if (total > MAX_POINTS) throw new RuleError("That sketch is too detailed to send.");
    const p = stroke.p.map((n) => {
      if (typeof n !== "number" || !Number.isFinite(n)) throw new RuleError("That sketch couldn't be sent.");
      return Math.min(1000, Math.max(0, Math.round(n)));
    });
    return { c: stroke.c!, w: stroke.w!, p };
  });
}

function current(state: GameState): Artwork {
  return state.artworks[state.index];
}

function submitFake(state: GameState, id: string, raw: string) {
  if (state.phase !== "writing") throw new RuleError("Writing time is over.");
  const artwork = current(state);
  if (artwork.artistId === id) throw new RuleError("You drew this one, so sit back.");
  if (!find(state, id)) throw new RuleError("You're not in this game.");
  if (state.fakes[id]) throw new RuleError("You've already sent your title.");
  const text = tidy(String(raw ?? ""));
  if (text.length < 3) throw new RuleError("Write a bit more.");
  if (text.length > MAX_FAKE) throw new RuleError(`Keep it under ${MAX_FAKE} characters.`);
  if (tooSimilar(text, artwork.post.title)) {
    throw new RuleError("Too close to the real title! Write something else.");
  }
  state.fakes[id] = text;
}

function submitVote(state: GameState, id: string, optionId: string) {
  if (state.phase !== "voting") throw new RuleError("Voting is over.");
  if (current(state).artistId === id) throw new RuleError("You drew this one, so you can't vote.");
  if (!find(state, id)) throw new RuleError("You're not in this game.");
  const option = state.options.find((o) => o.id === optionId);
  if (!option) throw new RuleError("That option doesn't exist.");
  if (option.authorIds.includes(id)) throw new RuleError("You can't vote for your own title.");
  state.votes[id] = optionId;
}

/** Connected players who still owe something in the current phase. */
function waitingOn(state: GameState): Player[] {
  const connected = state.players.filter((p) => p.connected);
  switch (state.phase) {
    case "drawing":
      return connected.filter((p) => state.choices[p.id] && !state.sketches[p.id]);
    case "writing":
      return connected.filter((p) => p.id !== current(state).artistId && !state.fakes[p.id]);
    case "voting":
      return connected.filter((p) => p.id !== current(state).artistId && !state.votes[p.id]);
    default:
      return [];
  }
}

function advanceIfEveryoneIsDone(state: GameState, ctx: Context) {
  const timed = state.phase === "drawing" || state.phase === "writing" || state.phase === "voting";
  const someoneConnected = state.players.some((p) => p.connected);
  if (timed && someoneConnected && waitingOn(state).length === 0) advance(state, ctx);
}

function advance(state: GameState, ctx: Context) {
  switch (state.phase) {
    case "drawing": {
      const drawn = state.players
        .filter((p) => pickedPost(state, p.id) && (state.sketches[p.id]?.length ?? 0) > 0)
        .map((p) => ({
          artistId: p.id,
          post: pickedPost(state, p.id)!,
          references: state.choices[p.id].filter((post) => post.id !== state.picks[p.id]),
          strokes: state.sketches[p.id],
        }));
      state.artworks = shuffle(drawn, ctx.random);
      state.sketches = {};
      if (state.artworks.length === 0) return finish(state);
      return startArtwork(state, 0, ctx);
    }
    case "writing":
      return startVoting(state, ctx);
    case "voting":
      return reveal(state, ctx);
    case "reveal":
      if (state.index + 1 < state.artworks.length) return startArtwork(state, state.index + 1, ctx);
      return finish(state);
  }
}

function startArtwork(state: GameState, index: number, ctx: Context) {
  state.index = index;
  state.fakes = {};
  state.options = [];
  state.votes = {};
  state.points = {};
  state.phase = "writing";
  state.deadline = ctx.now + DURATIONS.writing;
}

function startVoting(state: GameState, ctx: Context) {
  const artwork = current(state);
  const options: Omit<Option, "id">[] = [{ text: artwork.post.title, kind: "real", authorIds: [] }];

  // Players who wrote the same fake share one option (and its points).
  for (const player of state.players) {
    const text = state.fakes[player.id];
    if (!text) continue;
    const same = options.find((o) => o.kind === "fake" && normalize(o.text) === normalize(text));
    if (same) same.authorIds.push(player.id);
    else options.push({ text, kind: "fake", authorIds: [player.id] });
  }

  // With few players there are too few options to make a real guess, so the
  // house adds real titles of other posts, from the same source if it can, so
  // they read in the same voice as the real one.
  let decoys = 0;
  const spares = [
    ...state.spare.filter((p) => p.source === artwork.post.source),
    ...state.spare.filter((p) => p.source !== artwork.post.source),
  ];
  for (const post of spares) {
    if (options.length >= MIN_OPTIONS || decoys >= MAX_DECOYS) break;
    if (options.some((o) => tooSimilar(o.text, post.title))) continue;
    options.push({ text: post.title, kind: "decoy", authorIds: [] });
    state.spare = state.spare.filter((p) => p.id !== post.id);
    state.usedPostIds.push(post.id);
    decoys++;
  }

  state.options = shuffle(options, ctx.random).map((o, i) => ({ ...o, id: String.fromCharCode(97 + i) }));
  state.votes = {};
  state.phase = "voting";
  state.deadline = ctx.now + DURATIONS.voting;
}

function reveal(state: GameState, ctx: Context) {
  const artwork = current(state);
  const points: Record<string, number> = {};
  const add = (id: string, n: number) => (points[id] = (points[id] ?? 0) + n);

  for (const [voterId, optionId] of Object.entries(state.votes)) {
    const option = state.options.find((o) => o.id === optionId);
    if (!option) continue;
    if (option.kind === "real") {
      add(voterId, POINTS.correct);
      add(artwork.artistId, POINTS.artist);
    } else if (option.kind === "fake") {
      for (const author of option.authorIds) add(author, POINTS.fooled);
    }
  }

  for (const player of state.players) player.score += points[player.id] ?? 0;
  state.points = points;
  state.phase = "reveal";
  state.deadline = ctx.now + DURATIONS.reveal;
}

function finish(state: GameState) {
  state.phase = "final";
  state.deadline = null;
  state.spare = [];
}

function backToLobby(state: GameState) {
  const { code, usedPostIds } = state;
  const players = state.players.filter((p) => p.connected).map((p) => ({ ...p, score: 0 }));
  Object.assign(state, newGame(code), { players, usedPostIds });
}

/** Everything one connection may see: no real titles or authors before the reveal. */
export function viewFor(state: GameState, viewer: { id: string; role: Role }, now: number): View {
  const me = viewer.role === "player" ? find(state, viewer.id) : undefined;
  const artwork = ["writing", "voting", "reveal"].includes(state.phase) ? current(state) : undefined;
  const pending = new Set(waitingOn(state).map((p) => p.id));
  const nameOf = (id: string) => find(state, id)?.name ?? "Someone";

  const players: PlayerSummary[] = state.players.map((p) => {
    const active =
      state.phase === "drawing"
        ? Boolean(state.choices[p.id])
        : state.phase === "writing" || state.phase === "voting"
          ? p.id !== artwork?.artistId
          : true;
    return { id: p.id, name: p.name, score: p.score, connected: p.connected, active, done: active && !pending.has(p.id) };
  });

  const view: View = {
    code: state.code,
    phase: state.phase,
    you: { id: viewer.id, role: viewer.role, joined: Boolean(me) },
    players,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    deadline: state.deadline,
    serverNow: now,
  };

  if (state.phase === "drawing" && me && state.choices[me.id]) {
    view.choices = state.choices[me.id].map((p) => ({ id: p.id, title: p.title, source: p.source }));
    const post = pickedPost(state, me.id);
    if (post) view.prompt = { title: post.title, source: post.source };
    view.submitted = Boolean(state.sketches[me.id]);
  }

  if (artwork) {
    view.artwork = {
      number: state.index + 1,
      total: state.artworks.length,
      artistId: artwork.artistId,
      artistName: nameOf(artwork.artistId),
      source: artwork.post.source,
      strokes: artwork.strokes,
      references: artwork.references.map((p) => ({ title: p.title, imageUrl: p.imageUrl })),
    };
  }

  if (state.phase === "writing" && me) {
    view.yourFake = state.fakes[me.id];
    view.submitted = Boolean(state.fakes[me.id]);
  }

  if (state.phase === "voting") {
    view.options = state.options.map((o) => ({ id: o.id, text: o.text, yours: Boolean(me && o.authorIds.includes(me.id)) }));
    if (me) {
      view.yourVote = state.votes[me.id];
      view.submitted = Boolean(state.votes[me.id]);
    }
  }

  if (state.phase === "reveal" && artwork) {
    const options: RevealOption[] = state.options.map((o) => ({
      id: o.id,
      text: o.text,
      kind: o.kind,
      authors: o.authorIds.map(nameOf),
      voters: Object.entries(state.votes)
        .filter(([, optionId]) => optionId === o.id)
        .map(([voterId]) => nameOf(voterId)),
    }));
    view.reveal = { post: artwork.post, options, points: state.points };
  }

  return view;
}
