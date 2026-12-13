import { describe, expect, it } from "vitest";
import type { Post, Stroke } from "./protocol";
import {
  DURATIONS,
  GRACE_MS,
  POINTS,
  RuleError,
  newGame,
  reduce,
  viewFor,
  type Action,
  type Batch,
  type GameState,
} from "./game";

const WORDS = ["apple", "banana", "cherry", "damson", "elder", "fig", "grape", "hazel"];

/** A batch of distinct posts from one source. */
function batch(source: string, count = 4): Batch {
  const posts: Post[] = Array.from({ length: count }, (_, i) => ({
    id: `${source}/${i}`,
    title: `${source} photo of a ${WORDS[i]} tree`,
    source,
    imageUrl: `https://example.com/${source}/${i}.jpg`,
    link: `https://example.com/${source}/${i}`,
  }));
  return { source, posts };
}

const batches = ["pics", "aww", "birding"].map((s) => batch(s));

const line: Stroke[] = [{ c: 0, w: 0, p: [0, 0, 500, 500] }];

function play(actions: Action[], state = newGame("ABCD"), now = 1_000) {
  // A fixed "random" keeps option order and prompts predictable.
  const ctx = { now, random: () => 0.5 };
  return actions.reduce((s, a) => reduce(s, a, ctx), state);
}

function lobby(names = ["Ana", "Ben", "Cai"]): GameState {
  return play(names.map((name) => ({ type: "join", id: name.toLowerCase(), name })));
}

function started(names?: string[]) {
  return play([{ type: "start", batches }], lobby(names));
}

/** Everyone draws; returns the state at the first writing phase. */
function drawn(names?: string[]) {
  const s = started(names);
  return play(s.players.map((p) => ({ type: "sketch", id: p.id, strokes: line })), s);
}

describe("lobby", () => {
  it("rejects duplicate names and joining after the start", () => {
    const s = lobby();
    expect(() => play([{ type: "join", id: "x", name: " ana " }], s)).toThrow(RuleError);
    expect(() => play([{ type: "join", id: "x", name: "Dee" }], started())).toThrow(/already started/);
  });

  it("lets a known player reconnect mid-game", () => {
    const s = play([{ type: "disconnect", id: "ana" }, { type: "join", id: "ana", name: "Ana" }], started());
    expect(s.players.find((p) => p.id === "ana")?.connected).toBe(true);
  });

  it("needs three connected players to start", () => {
    expect(() => play([{ type: "start", batches }], lobby(["Ana", "Ben"]))).toThrow(/at least 3/);
  });
});

describe("dealing sources", () => {
  it("gives every player a different source when there are enough", () => {
    const s = started();
    expect(new Set(Object.values(s.prompts).map((p) => p.source)).size).toBe(3);
    expect(s.phase).toBe("drawing");
  });

  it("shares sources, never posts, when there are more players than sources", () => {
    const s = play([{ type: "start", batches: batches.slice(0, 2) }], lobby(["Ana", "Ben", "Cai", "Dee", "Eve"]));
    const prompts = Object.values(s.prompts);
    expect(new Set(prompts.map((p) => p.id)).size).toBe(5);
    expect(new Set(prompts.map((p) => p.source)).size).toBe(2);
  });

  it("falls back to other sources when one runs out", () => {
    const tiny = batch("tiny", 1);
    const s = play([{ type: "start", batches: [tiny, batch("pics")] }], lobby(["Ana", "Ben", "Cai", "Dee"]));
    expect(Object.values(s.prompts)).toHaveLength(4);
  });

  it("explains when no source could be reached", () => {
    expect(() => play([{ type: "start", batches: [] }], lobby())).toThrow(/Couldn't reach/);
  });

  it("keeps the leftovers as decoys and drops them when the game ends", () => {
    const s = started();
    expect(s.spare).toHaveLength(12 - 3);
  });
});

describe("drawing", () => {
  it("moves on once every player has submitted", () => {
    const s = drawn();
    expect(s.phase).toBe("writing");
    expect(s.artworks).toHaveLength(3);
  });

  it("skips blank sketches when time runs out", () => {
    let s = play([{ type: "sketch", id: "ana", strokes: line }], started());
    s = play([{ type: "tick" }], s, 1_000 + DURATIONS.drawing + GRACE_MS);
    expect(s.phase).toBe("writing");
    expect(s.artworks.map((a) => a.artistId)).toEqual(["ana"]);
  });

  it("waits for the grace period after the deadline", () => {
    const s = play([{ type: "tick" }], started(), 1_000 + DURATIONS.drawing);
    expect(s.phase).toBe("drawing");
  });

  it("rejects malformed sketches", () => {
    const bad = [{ c: 9, w: 0, p: [1, 2] }];
    expect(() => play([{ type: "sketch", id: "ana", strokes: bad }], started())).toThrow(RuleError);
  });
});

describe("writing and voting", () => {
  it("does not let the artist write or vote", () => {
    const s = drawn();
    const artist = s.artworks[0].artistId;
    expect(() => play([{ type: "fake", id: artist, text: "Something" }], s)).toThrow(/drew this/);
  });

  it("rejects a fake that matches the real title", () => {
    const s = drawn();
    const writer = s.players.find((p) => p.id !== s.artworks[0].artistId)!.id;
    const real = s.artworks[0].post.title;
    expect(() => play([{ type: "fake", id: writer, text: real.toUpperCase() + "!" }], s)).toThrow(/Too close/);
  });

  it("adds a house decoy from the sketch's own source so there are at least four options", () => {
    let s = drawn();
    const writers = s.players.filter((p) => p.id !== s.artworks[0].artistId);
    s = play(writers.map((p, i) => ({ type: "fake", id: p.id, text: `A totally made up title ${i}` })), s);
    expect(s.phase).toBe("voting");
    expect(s.options).toHaveLength(4);
    const decoys = s.options.filter((o) => o.kind === "decoy");
    expect(decoys).toHaveLength(1);
    expect(decoys[0].text.startsWith(s.artworks[0].post.source)).toBe(true);
  });

  it("merges identical fakes into one option", () => {
    let s = drawn(["Ana", "Ben", "Cai", "Dee"]);
    const writers = s.players.filter((p) => p.id !== s.artworks[0].artistId);
    s = play(writers.map((p) => ({ type: "fake", id: p.id, text: "My cat in a box" })), s);
    const fakes = s.options.filter((o) => o.kind === "fake");
    expect(fakes).toHaveLength(1);
    expect(fakes[0].authorIds).toHaveLength(3);
  });

  it("scores the reveal", () => {
    let s = drawn();
    const artist = s.artworks[0].artistId;
    const [w1, w2] = s.players.filter((p) => p.id !== artist).map((p) => p.id);
    s = play(
      [
        { type: "fake", id: w1, text: "A dog wearing sunglasses" },
        { type: "fake", id: w2, text: "My grandma's lasagna" },
      ],
      s,
    );
    const real = s.options.find((o) => o.kind === "real")!.id;
    const w2fake = s.options.find((o) => o.authorIds.includes(w2))!.id;
    expect(() => play([{ type: "vote", id: w2, option: w2fake }], s)).toThrow(/your own/);

    s = play(
      [
        { type: "vote", id: w1, option: real },
        { type: "vote", id: w2, option: s.options.find((o) => o.authorIds.includes(w1))!.id },
      ],
      s,
    );
    expect(s.phase).toBe("reveal");
    expect(s.points).toEqual({ [w1]: POINTS.correct + POINTS.fooled, [artist]: POINTS.artist });
    expect(s.players.find((p) => p.id === w2)!.score).toBe(0);
  });

  it("does not wait for disconnected players", () => {
    let s = drawn();
    const artist = s.artworks[0].artistId;
    const [w1, w2] = s.players.filter((p) => p.id !== artist).map((p) => p.id);
    s = play([{ type: "fake", id: w1, text: "Something silly here" }, { type: "disconnect", id: w2 }], s);
    expect(s.phase).toBe("voting");
  });
});

describe("full game", () => {
  it("plays every sketch, then finishes and can restart with new posts", () => {
    let s = drawn();
    let now = 1_000;
    const later = () => (now += 1_000_000);
    for (let round = 0; round < 3; round++) {
      expect(s.phase).toBe("writing");
      s = play([{ type: "tick" }], s, later());
      expect(s.phase).toBe("voting");
      s = play([{ type: "tick" }], s, later());
      expect(s.phase).toBe("reveal");
      s = play([{ type: "next" }], s);
    }
    expect(s.phase).toBe("final");
    expect(s.spare).toEqual([]);

    const used = new Set(s.usedPostIds);
    s = play([{ type: "again" }, { type: "start", batches }], s);
    expect(Object.values(s.prompts).every((p) => !used.has(p.id))).toBe(true);
    expect(s.players.every((p) => p.score === 0)).toBe(true);
  });
});

describe("views", () => {
  it("only shows a player their own prompt", () => {
    const s = started();
    const view = viewFor(s, { id: "ana", role: "player" }, 0);
    expect(view.prompt?.title).toBe(s.prompts.ana.title);
    expect(viewFor(s, { id: "host", role: "host" }, 0).prompt).toBeUndefined();
  });

  it("hides which option is real until the reveal", () => {
    let s = drawn();
    s = play([{ type: "tick" }], s, 1_000_000_000);
    const view = viewFor(s, { id: "host", role: "host" }, 0);
    expect(JSON.stringify(view)).not.toContain('"real"');
    expect(view.reveal).toBeUndefined();
  });
});
