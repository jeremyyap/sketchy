import { describe, expect, it } from "vitest";
import { cleanTitle, rejectReason } from "./titles";
import { tooSimilar } from "./text";

describe("title filter", () => {
  // Real titles seen on Lemmy photo communities.
  it.each([
    "Goats drinking water at noon in my village in Sudan [OC]",
    "Cardinal flying directly towards the camera By Scott Taylor",
    "This is Colby-Jack doing his best to catch the fly (pic by Matt Brown)",
    "Puffins, Iceland at sunset",
    "TV stopped working today",
  ])("keeps %s", (title) => {
    expect(rejectReason(title)).toBeNull();
  });

  it.each([
    ["True", "too few words"],
    ["hmmm what is this", "just hmmm"],
    ["Chat, is this true?", "a question"],
    ["so cute omg 🐶🐶🐶🐶🐶🐶🐶🐶🐶🐶🐶🐶", "mostly symbols or emoji"],
    ["Thanks for 13 years, RIP Whisky", "sensitive topic"],
  ])("drops %s", (title, reason) => {
    expect(rejectReason(title)).toBe(reason);
  });

  it("strips OC tags", () => {
    expect(cleanTitle("Sunset in my village [OC]")).toBe("Sunset in my village");
  });
});

describe("tooSimilar", () => {
  it("catches the same title with different case, punctuation or word order", () => {
    expect(tooSimilar("Puffins, Iceland at sunset", "puffins iceland at sunset!")).toBe(true);
    expect(tooSimilar("Sunset puffins at Iceland", "Puffins at Iceland sunset")).toBe(true);
    expect(tooSimilar("Puffins, Iceland at sunset", "Puffns Iceland at sunset")).toBe(true);
  });

  it("lets different titles through", () => {
    expect(tooSimilar("Puffins, Iceland at sunset", "My neighbour's cat on the roof")).toBe(false);
  });
});
