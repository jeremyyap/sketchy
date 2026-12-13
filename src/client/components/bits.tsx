import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { PlayerSummary } from "../../shared/protocol";
import { useSecondsLeft } from "../room";

export function Timer({ deadline, serverNow }: { deadline: number | null; serverNow: () => number }) {
  const seconds = useSecondsLeft(deadline, serverNow);
  if (seconds === null) return null;
  return <div className={`timer ${seconds <= 10 ? "timer--low" : ""}`}>{seconds}</div>;
}

/** Player chips. In timed phases, each shows whether that player is done. */
export function Roster({ players, showDone }: { players: PlayerSummary[]; showDone: boolean }) {
  return (
    <ul className="roster">
      {players.map((p) => (
        <li
          key={p.id}
          className={[
            "chip",
            showDone && p.active && p.done ? "chip--done" : "",
            showDone && !p.active ? "chip--idle" : "",
            p.connected ? "" : "chip--away",
          ].join(" ")}
        >
          {p.name}
          {showDone && p.active && p.done && <span aria-label="done"> ✓</span>}
          {!p.connected && <span className="chip__note"> (away)</span>}
        </li>
      ))}
    </ul>
  );
}

export function QrCode({ text }: { text: string }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    QRCode.toString(text, { type: "svg", margin: 1, color: { dark: "#1f1d2bff", light: "#00000000" } }).then(setSvg);
  }, [text]);
  return <div className="qr" dangerouslySetInnerHTML={{ __html: svg }} />;
}

export function ErrorToast({ message, onClose }: { message: string | null; onClose: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onClose, 4000);
    return () => clearTimeout(timer);
  }, [message, onClose]);
  if (!message) return null;
  return (
    <div className="toast" role="alert" onClick={onClose}>
      {message}
    </div>
  );
}

export function Logo({ small = false }: { small?: boolean }) {
  return <div className={`logo ${small ? "logo--small" : ""}`}>Sketchy</div>;
}
