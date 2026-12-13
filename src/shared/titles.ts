// Decides which Lemmy post titles make good drawing prompts.
//
// A good prompt describes what is in the photo ("Goats drinking water at noon
// in my village"). Titles that only make sense next to the picture ("True",
// "Thanks, Mom", "hmmm") or ask a question are dropped.

const TAGS = /\s*[[(](?:oc|original content)[\])]\s*/gi;

/** Remove tags like "[OC]" and stray whitespace that say nothing about the photo. */
export function cleanTitle(title: string): string {
  return title.replace(TAGS, " ").replace(/\s+/g, " ").trim();
}

// Topics that turn a party game sour. Deliberately short: extend it as bad
// prompts turn up, rather than guessing at everything up front.
const AVOID =
  /\b(trump|musk|maga|biden|harris|gaza|israel|palestin\w*|ukrain\w*|russia\w*|nazi\w*|genocide|rip|died|dead|death|funeral|cancer|euthan\w*|put down|passed away|rainbow bridge)\b/i;

const WORD = /[\p{L}\p{N}]+/gu;

export function rejectReason(rawTitle: string): string | null {
  const title = cleanTitle(rawTitle);
  const words = title.match(WORD) ?? [];
  if (words.length < 3) return "too few words";
  if (title.length > 110) return "too long";
  if (title.includes("?")) return "a question";
  if (/https?:\/\/|www\./i.test(title)) return "has a link";
  if (/^h+m+\b/i.test(title)) return "just hmmm";
  const visible = title.replace(/\s/g, "");
  const wordChars = visible.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (wordChars < visible.length * 0.75) return "mostly symbols or emoji";
  if (AVOID.test(title)) return "sensitive topic";
  return null;
}

export function isDrawable(title: string): boolean {
  return rejectReason(title) === null;
}
