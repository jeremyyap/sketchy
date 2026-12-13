// The host's writing screen, shown as a social feed: real posts from the same
// source either side, and the sketch in the middle with its title missing.

import { useState } from "react";
import type { Stroke } from "../../shared/protocol";
import { SketchView } from "./sketch";

type Reference = { title: string; imageUrl: string };

function PostHeader({ source, by }: { source: string; by?: string }) {
  return (
    <header className="post__head">
      <span className="post__avatar" aria-hidden />
      <span className="post__source">{source}</span>
      {by && <span className="post__by">· sketched by {by}</span>}
    </header>
  );
}

export function Feed({
  source,
  references,
  strokes,
  artistName,
}: {
  source: string;
  references: Reference[];
  strokes: Stroke[];
  artistName: string;
}) {
  const [before, ...after] = references;
  const sketch = (
    <article className="post post--sketch" key="sketch">
      <PostHeader source={source} by={artistName} />
      <div className="post__title">
        <MissingTitle />
      </div>
      <div className="post__media">
        <SketchView strokes={strokes} replay />
      </div>
    </article>
  );

  return (
    <div className="feed">
      {before && <ReferencePost source={source} post={before} />}
      {sketch}
      {after.map((post) => (
        <ReferencePost key={post.imageUrl} source={source} post={post} />
      ))}
    </div>
  );
}

function ReferencePost({ source, post }: { source: string; post: Reference }) {
  // Photos live on other people's servers; if one is gone, the title alone still helps.
  const [broken, setBroken] = useState(false);
  return (
    <article className="post post--reference">
      <PostHeader source={source} />
      <div className="post__title">{post.title}</div>
      {!broken && (
        <div className="post__media">
          <img src={post.imageUrl} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
        </div>
      )}
    </article>
  );
}

/** Grey bars standing in for the missing title. */
function MissingTitle() {
  return (
    <span className="missing" aria-label="Title hidden">
      <span />
      <span />
    </span>
  );
}
