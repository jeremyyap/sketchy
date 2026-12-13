// The shared screen (TV or laptop) everyone looks at. It hosts the room but
// doesn't play: it shows the code, the sketches, the options and the reveal.

import { useMemo } from "react";
import type { View } from "../shared/protocol";
import { ErrorToast, Logo, QrCode, Roster, Timer } from "./components/bits";
import { Feed } from "./components/feed";
import { SketchView } from "./components/sketch";
import { useRoom, type RoomConnection } from "./room";

export function Host({ code }: { code: string }) {
  const hello = useMemo(() => ({ t: "hello", role: "host" }) as const, []);
  const room = useRoom(code, hello);
  const { view } = room;

  return (
    <main className="host">
      <ErrorToast message={room.error} onClose={room.clearError} />
      {!view ? <p className="muted center">Opening room {code}…</p> : <HostPhase view={view} room={room} />}
      {!room.connected && view && <div className="banner">Reconnecting…</div>}
    </main>
  );
}

function HostPhase({ view, room }: { view: View; room: RoomConnection }) {
  const timer = <Timer deadline={view.deadline} serverNow={room.serverNow} />;
  const joinUrl = `${location.origin}/${view.code}`;
  const connected = view.players.filter((p) => p.connected).length;

  switch (view.phase) {
    case "lobby":
      return (
        <section className="lobby">
          <div className="lobby__join">
            <Logo />
            <p className="lead">Draw real photo posts from their titles. Fake the titles. Find the real one.</p>
            <div className="join-card">
              <QrCode text={joinUrl} />
              <div>
                <p className="muted">Join on your phone at</p>
                <p className="join-card__url">{location.host}</p>
                <p className="muted">with the code</p>
                <p className="code">{view.code}</p>
              </div>
            </div>
            {/^(localhost|127\.|\[::1\])/.test(location.hostname) && (
              <p className="muted small">
                Phones can't reach {location.hostname}. Open this page at your computer's network address (the
                “Network” URL the dev server prints) so the QR code works.
              </p>
            )}
          </div>
          <div className="lobby__players">
            <h2>
              Players <span className="muted">{view.players.length}/{view.maxPlayers}</span>
            </h2>
            {view.players.length ? (
              <Roster players={view.players} showDone={false} />
            ) : (
              <p className="muted">Waiting for players to join…</p>
            )}
            <button className="button button--big" disabled={connected < view.minPlayers} onClick={() => room.send({ t: "start" })}>
              Start game
            </button>
            {connected < view.minPlayers && (
              <p className="muted">Need {view.minPlayers - connected} more to start.</p>
            )}
          </div>
        </section>
      );

    case "drawing":
      return (
        <section className="stage">
          <header className="stage__head">
            <Logo small />
            {timer}
          </header>
          <h1 className="headline">Everyone's drawing a real post title.</h1>
          <p className="lead">Look at your phone. Draw what the title describes.</p>
          <Roster players={view.players} showDone />
        </section>
      );

    case "writing":
      return (
        <section className="stage">
          <header className="stage__head">
            <Logo small />
            <h1 className="headline headline--inline">What's the missing title?</h1>
            {timer}
          </header>
          <p className="lead">
            Sketch {view.artwork!.number} of {view.artwork!.total}. Write a fake title on your phone that fits in with
            the real posts around it.
          </p>
          <Feed
            source={view.artwork!.source}
            references={view.artwork!.references}
            strokes={view.artwork!.strokes}
            artistName={view.artwork!.artistName}
          />
          <Roster players={view.players} showDone />
        </section>
      );

    case "voting":
      return (
        <section className="stage">
          <header className="stage__head">
            <Logo small />
            <p className="muted">
              Sketch {view.artwork!.number} of {view.artwork!.total} · by {view.artwork!.artistName} · from{" "}
              {view.artwork!.source}
            </p>
            {timer}
          </header>
          <div className="split">
            <div className="frame">
              <SketchView strokes={view.artwork!.strokes} />
            </div>
            <div className="split__side">
              <h1 className="headline">Which one is real?</h1>
              <ol className="options">
                {view.options!.map((o) => (
                  <li key={o.id} className="option">
                    <span className="option__letter">{o.id.toUpperCase()}</span>
                    {o.text}
                  </li>
                ))}
              </ol>
              <Roster players={view.players} showDone />
            </div>
          </div>
        </section>
      );

    case "reveal": {
      const { post, options, points } = view.reveal!;
      const ordered = [...options].sort((a, b) => Number(a.kind === "real") - Number(b.kind === "real"));
      return (
        <section className="stage">
          <header className="stage__head">
            <Logo small />
            <p className="muted">
              Sketch {view.artwork!.number} of {view.artwork!.total} · by {view.artwork!.artistName}
            </p>
            {timer}
          </header>
          <div className="reveal">
            <div className="reveal__pair">
              <figure className="frame">
                <SketchView strokes={view.artwork!.strokes} />
                <figcaption>{view.artwork!.artistName}'s sketch</figcaption>
              </figure>
              <figure className="frame frame--photo">
                <img src={post.imageUrl} alt={post.title} referrerPolicy="no-referrer" />
                <figcaption>
                  <a href={post.link} target="_blank" rel="noreferrer">
                    The real post on {post.source}
                  </a>
                </figcaption>
              </figure>
            </div>
            <ol className="options options--reveal">
              {ordered.map((o) => (
                <li key={o.id} className={`option option--${o.kind}`}>
                  <span className="option__letter">{o.id.toUpperCase()}</span>
                  <div>
                    <div>{o.text}</div>
                    <div className="option__meta">
                      {o.kind === "real" && <strong>The real title</strong>}
                      {o.kind === "fake" && <>Fake by {o.authors.join(" & ")}</>}
                      {o.kind === "decoy" && <>House decoy: a real title from another post</>}
                      {o.voters.length > 0 && <> · picked by {o.voters.join(", ")}</>}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
            <ul className="points">
              {view.players
                .filter((p) => points[p.id])
                .map((p) => (
                  <li key={p.id}>
                    {p.name} <strong>+{points[p.id]}</strong>
                  </li>
                ))}
            </ul>
            <button className="button" onClick={() => room.send({ t: "next" })}>
              {view.artwork!.number < view.artwork!.total ? "Next sketch" : "Final scores"}
            </button>
          </div>
        </section>
      );
    }

    case "final": {
      const ranked = [...view.players].sort((a, b) => b.score - a.score);
      return (
        <section className="stage stage--final">
          <Logo />
          <h1 className="headline">Final scores</h1>
          <ol className="ranking">
            {ranked.map((p, i) => (
              <li key={p.id} className={i === 0 ? "ranking__winner" : ""}>
                <span>{p.name}</span>
                <strong>{p.score}</strong>
              </li>
            ))}
          </ol>
          <button className="button button--big" onClick={() => room.send({ t: "again" })}>
            Play again
          </button>
        </section>
      );
    }
  }
}
