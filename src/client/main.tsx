import { StrictMode, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { Logo } from "./components/bits";
import { Host } from "./Host";
import { Player } from "./Player";
import { isRoomCode, newRoomCode } from "./room";
import "./styles.css";

// Routes: /host/ABCD is the shared screen, /ABCD is a player's phone.
function App() {
  const path = location.pathname.replace(/^\/+|\/+$/g, "").toUpperCase();
  const host = path.match(/^HOST\/([A-Z]{4})$/);
  if (host) return <Host code={host[1]} />;
  if (isRoomCode(path)) return <Player code={path} />;
  return <Home />;
}

function Home() {
  const [code, setCode] = useState("");
  const join = (event: FormEvent) => {
    event.preventDefault();
    if (isRoomCode(code)) location.assign(`/${code}`);
  };

  return (
    <main className="home">
      <Logo />
      <p className="lead">
        A party game for 3–10 players. Everyone sketches a real photo post from its title, writes fake titles for
        each other's sketches, and guesses which title is real.
      </p>
      <div className="home__cards">
        <section className="panel">
          <h2 className="headline headline--small">On the big screen</h2>
          <p className="muted">Open this on a TV or laptop everyone can see.</p>
          <button className="button button--big" onClick={() => location.assign(`/host/${newRoomCode()}`)}>
            Host a game
          </button>
        </section>
        <form className="panel" onSubmit={join}>
          <h2 className="headline headline--small">On your phone</h2>
          <input
            className="input input--code"
            placeholder="CODE"
            value={code}
            maxLength={4}
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
          />
          <button className="button button--big" disabled={!isRoomCode(code)}>
            Join
          </button>
        </form>
      </div>
      <p className="muted small">Prompts are real image posts from Lemmy photo communities.</p>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
