// A player's phone: join, draw your prompt, write fakes, vote.

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { Stroke, View } from "../shared/protocol";
import { ErrorToast, Logo, Timer } from "./components/bits";
import { SketchPad } from "./components/sketch";
import { savedName, useRoom, useSecondsLeft, type RoomConnection } from "./room";

export function Player({ code }: { code: string }) {
  const [name, setName] = useState<string | null>(() => savedName.get() || null);
  const hello = useMemo(() => (name ? ({ t: "hello", role: "player", name } as const) : null), [name]);
  const room = useRoom(code, hello);
  const { view } = room;
  const me = view?.players.find((p) => p.id === view.you.id);

  const needsName = !name || (view?.phase === "lobby" && !view.you.joined && room.error);

  return (
    <main className="phone">
      <ErrorToast message={room.error} onClose={room.clearError} />
      <header className="phone__bar">
        <Logo small />
        <span className="muted">{code}</span>
        {me && (
          <span className="phone__me">
            {me.name} · <strong>{me.score}</strong>
          </span>
        )}
        {view && <Timer deadline={view.deadline} serverNow={room.serverNow} />}
      </header>
      {!room.connected && <div className="banner">Connecting…</div>}
      {needsName ? (
        <JoinForm
          initial={name ?? savedName.get()}
          onJoin={(n) => {
            savedName.set(n);
            room.clearError();
            setName(n);
          }}
        />
      ) : view ? (
        <PlayerPhase view={view} room={room} />
      ) : null}
    </main>
  );
}

function JoinForm({ initial, onJoin }: { initial: string; onJoin: (name: string) => void }) {
  const [value, setValue] = useState(initial);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim()) onJoin(value.trim());
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h1 className="headline">What's your name?</h1>
      <input
        className="input"
        value={value}
        maxLength={16}
        autoFocus
        autoComplete="nickname"
        onChange={(e) => setValue(e.target.value)}
      />
      <button className="button button--big" disabled={!value.trim()}>
        Join
      </button>
    </form>
  );
}

function PlayerPhase({ view, room }: { view: View; room: RoomConnection }) {
  const artist = view.artwork?.artistId === view.you.id;

  if (!view.you.joined) {
    return (
      <Panel title="This game has already started">
        <p>Watch the big screen. You can join when they play again.</p>
      </Panel>
    );
  }

  switch (view.phase) {
    case "lobby":
      return (
        <Panel title="You're in!">
          <p>Waiting for the host to start the game.</p>
          <p className="muted">{view.players.length} players so far.</p>
        </Panel>
      );

    case "drawing":
      if (!view.choices) return <Panel title="Sit this one out">You joined after the drawing started.</Panel>;
      if (view.submitted) return <Panel title="Nice!">Waiting for everyone else to finish drawing.</Panel>;
      if (!view.prompt) return <Picker view={view} room={room} />;
      return <Drawing view={view} room={room} />;

    case "writing":
      if (artist) return <Panel title="That's your sketch!">Everyone is writing fake titles for it.</Panel>;
      return <Writing key={view.artwork!.number} room={room} yourFake={view.yourFake} />;

    case "voting":
      if (artist) return <Panel title="Your sketch is up">Everyone is guessing the real title.</Panel>;
      return (
        <section className="panel">
          <h1 className="headline">Which title is real?</h1>
          <div className="choices">
            {view.options!.map((o) => (
              <button
                key={o.id}
                className={`choice ${view.yourVote === o.id ? "is-on" : ""}`}
                disabled={o.yours}
                onClick={() => room.send({ t: "vote", option: o.id })}
              >
                <span className="option__letter">{o.id.toUpperCase()}</span>
                {o.text}
                {o.yours && <span className="muted"> (yours)</span>}
              </button>
            ))}
          </div>
          {view.yourVote && <p className="muted">Vote in. You can change it until time's up.</p>}
        </section>
      );

    case "reveal": {
      const earned = view.reveal!.points[view.you.id] ?? 0;
      return (
        <Panel title="Look at the big screen!">
          <p className="big-number">{earned ? `+${earned}` : "+0"}</p>
          <p className="muted">points this round</p>
        </Panel>
      );
    }

    case "final": {
      const ranked = [...view.players].sort((a, b) => b.score - a.score);
      const place = ranked.findIndex((p) => p.id === view.you.id) + 1;
      return (
        <Panel title={place === 1 ? "You won!" : `You came #${place}`}>
          <p className="big-number">{ranked[place - 1]?.score ?? 0}</p>
          <p className="muted">The host can start another game.</p>
        </Panel>
      );
    }
  }
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel panel--center">
      <h1 className="headline">{title}</h1>
      <div className="lead">{children}</div>
    </section>
  );
}

function Picker({ view, room }: { view: View; room: RoomConnection }) {
  return (
    <section className="panel">
      <h1 className="headline">Pick one to draw</h1>
      <p className="muted">The other two go on the big screen as examples. The clock is running!</p>
      <div className="choices">
        {view.choices!.map((c) => (
          <button key={c.id} className="choice" onClick={() => room.send({ t: "pick", post: c.id })}>
            {c.title}
          </button>
        ))}
      </div>
    </section>
  );
}

function Drawing({ view, room }: { view: View; room: RoomConnection }) {
  const strokes = useRef<Stroke[]>([]);
  const onChange = useCallback((s: Stroke[]) => (strokes.current = s), []);
  const seconds = useSecondsLeft(view.deadline, room.serverNow);
  const sent = useRef(false);

  const submit = useCallback(() => {
    if (sent.current) return;
    sent.current = true;
    room.send({ t: "sketch", strokes: strokes.current });
  }, [room]);

  // Hand in whatever is on the canvas when time runs out.
  useEffect(() => {
    if (seconds === 0) submit();
  }, [seconds, submit]);

  return (
    <section className="panel">
      <div className="prompt">
        <span className="muted">Draw this post from {view.prompt!.source}</span>
        <strong>{view.prompt!.title}</strong>
      </div>
      <SketchPad onChange={onChange} />
      <button className="button button--big" onClick={submit}>
        Done
      </button>
    </section>
  );
}

function Writing({ room, yourFake }: { room: RoomConnection; yourFake?: string }) {
  const [text, setText] = useState(yourFake ?? "");
  const [editing, setEditing] = useState(!yourFake);

  // The server confirms by echoing the fake back; an error keeps the form open.
  useEffect(() => {
    if (room.error) setEditing(true);
  }, [room.error]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) return;
    room.send({ t: "fake", text });
    setEditing(false);
  };

  if (!editing && yourFake) {
    return (
      <Panel title="Sent!">
        <p>“{yourFake}”</p>
        <button className="button button--quiet" onClick={() => setEditing(true)}>
          Change it
        </button>
      </Panel>
    );
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h1 className="headline">Write a fake title</h1>
      <p className="muted">Look at the big screen. Make it sound like the real posts around the sketch.</p>
      <textarea
        className="input"
        value={text}
        maxLength={100}
        rows={3}
        autoFocus
        onChange={(e) => setText(e.target.value)}
      />
      <button className="button button--big" disabled={!text.trim()}>
        Send
      </button>
    </form>
  );
}
