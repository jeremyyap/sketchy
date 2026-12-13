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
function batch(source: string, count = 6): Batch {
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

/** Every player picks their first choice. */
function picked(names?: string[]) {
  const s = started(names);
  return play(s.players.map((p) => ({ type: "pick", id: p.id, post: s.choices[p.id][0].id })), s);
}

/** Everyone draws; returns the state at the first writing phase. */
function drawn(names?: string[]) {
  const s = picked(names);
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
    expect(new Set(Object.values(s.choices).map((c) => c[0].source)).size).toBe(3);
    expect(s.phase).toBe("drawing");
  });

  it("deals three choices, all from the player's own source", () => {
    const s = started();
    for (const choices of Object.values(s.choices)) {
      expect(choices).toHaveLength(3);
      expect(new Set(choices.map((p) => p.source)).size).toBe(1);
    }
  });

  it("shares sources, never posts, when there are more players than sources", () => {
    const s = play([{ type: "start", batches: batches.slice(0, 2) }], lobby(["Ana", "Ben", "Cai", "Dee", "Eve"]));
    const dealt = Object.values(s.choices).flat();
    expect(new Set(dealt.map((p) => p.id)).size).toBe(dealt.length);
    expect(new Set(dealt.map((p) => p.source)).size).toBe(2);
  });

  it("deals fewer choices when a source runs short, and none to pick from one", () => {
    const s = play([{ type: "start", batches: [batch("tiny", 1), batch("pics", 4)] }], lobby());
    const counts = Object.values(s.choices).map((c) => c.length).sort();
    expect(counts.reduce((a, b) => a + b)).toBe(5);
    const single = Object.keys(s.choices).find((id) => s.choices[id].length === 1)!;
    expect(s.picks[single]).toBe(s.choices[single][0].id);
  });

  it("explains when no source could be reached", () => {
    expect(() => play([{ type: "start", batches: [] }], lobby())).toThrow(/Couldn't reach/);
  });

  it("keeps undealt posts as decoys", () => {
    const s = started();
    expect(s.spare).toHaveLength(18 - 9);
    const dealt = new Set(Object.values(s.choices).flat().map((p) => p.id));
    expect(s.spare.some((p) => dealt.has(p.id))).toBe(false);
  });
});

describe("picking", () => {
  it("only lets a player pick one of their own choices, once", () => {
    const s = started();
    const [mine, other] = [s.choices.ana[1].id, s.choices.ben[0].id];
    expect(() => play([{ type: "pick", id: "ana", post: other }], s)).toThrow(/isn't one of your choices/);
    const after = play([{ type: "pick", id: "ana", post: mine }], s);
    expect(after.picks.ana).toBe(mine);
    expect(() => play([{ type: "pick", id: "ana", post: s.choices.ana[0].id }], after)).toThrow(/already picked/);
  });

  it("needs a pick before a sketch", () => {
    expect(() => play([{ type: "sketch", id: "ana", strokes: line }], started())).toThrow(/Pick a title/);
  });

  it("puts the unpicked titles beside the sketch as references", () => {
    const s = started();
    const s2 = play(
      [
        ...s.players.map((p): Action => ({ type: "pick", id: p.id, post: s.choices[p.id][1].id })),
        ...s.players.map((p): Action => ({ type: "sketch", id: p.id, strokes: line })),
      ],
      s,
    );
    const art = s2.artworks[0];
    expect(art.post.id).toBe(s.choices[art.artistId][1].id);
    expect(art.references.map((p) => p.id)).toEqual([s.choices[art.artistId][0].id, s.choices[art.artistId][2].id]);
    const view = viewFor(s2, { id: "host", role: "host" }, 0);
    expect(view.artwork?.references.map((r) => r.title)).toEqual(art.references.map((p) => p.title));
    expect(JSON.stringify(view)).not.toContain(art.post.title);
  });
});

describe("drawing", () => {
  it("moves on once every player has submitted", () => {
    const s = drawn();
    expect(s.phase).toBe("writing");
    expect(s.artworks).toHaveLength(3);
  });

  it("skips blank sketches when time runs out", () => {
    let s = play([{ type: "sketch", id: "ana", strokes: line }], picked());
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

  it("does not let a writer change their fake once sent", () => {
    const s = drawn();
    const writer = s.players.find((p) => p.id !== s.artworks[0].artistId)!.id;
    const sent = play([{ type: "fake", id: writer, text: "My first idea" }], s);
    expect(() => play([{ type: "fake", id: writer, text: "A better idea" }], sent)).toThrow(/already sent/);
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
    expect(Object.values(s.choices).flat().every((p) => !used.has(p.id))).toBe(true);
    expect(s.players.every((p) => p.score === 0)).toBe(true);
  });
});

describe("views", () => {
  it("only shows a player their own choices and pick", () => {
    const s = picked();
    const view = viewFor(s, { id: "ana", role: "player" }, 0);
    expect(view.choices?.map((c) => c.id)).toEqual(s.choices.ana.map((p) => p.id));
    expect(view.prompt?.title).toBe(s.choices.ana[0].title);
    const host = viewFor(s, { id: "host", role: "host" }, 0);
    expect(host.prompt).toBeUndefined();
    expect(host.choices).toBeUndefined();
  });

  it("hides which option is real until the reveal", () => {
    let s = drawn();
    s = play([{ type: "tick" }], s, 1_000_000_000);
    const view = viewFor(s, { id: "host", role: "host" }, 0);
    expect(JSON.stringify(view)).not.toContain('"real"');
    expect(view.reveal).toBeUndefined();
  });
});
