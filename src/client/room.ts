import PartySocket from "partysocket";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ClientMessage, Role, ServerMessage, View } from "../shared/protocol";

const CODE_LETTERS = "BCDFGHJKLMNPQRSTVWXZ"; // no vowels, so codes never spell words

export function newRoomCode(): string {
  return Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join("");
}

export function isRoomCode(code: string): boolean {
  return /^[A-Z]{4}$/.test(code);
}

// crypto.randomUUID only exists on https and localhost, and phones on the
// local network reach the dev server over plain http.
function randomId(): string {
  return Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
}

/** A stable id per room and role, so a refreshed or reconnected phone is the same player. */
function clientId(code: string, role: Role): string {
  const key = `sketchy:id:${code}:${role}`;
  let id = localStorage.getItem(key);
  if (!id) {
    id = randomId();
    localStorage.setItem(key, id);
  }
  return id;
}

export const savedName = {
  get: () => localStorage.getItem("sketchy:name") ?? "",
  set: (name: string) => localStorage.setItem("sketchy:name", name),
};

export type RoomConnection = {
  view: View | null;
  connected: boolean;
  error: string | null;
  clearError: () => void;
  send: (message: ClientMessage) => void;
  /** Server time now, corrected for this device's clock. */
  serverNow: () => number;
};

/**
 * Connects to a room and keeps its latest view. `hello` is sent on every
 * (re)connect so the server knows who this is after a phone wakes up.
 */
export function useRoom(code: string, hello: ClientMessage | null): RoomConnection {
  const [view, setView] = useState<View | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const socketRef = useRef<PartySocket | null>(null);
  const helloRef = useRef(hello);
  const offsetRef = useRef(0);
  const role = hello?.t === "hello" ? hello.role : "player";

  useEffect(() => {
    const socket = new PartySocket({
      host: location.host,
      party: "room",
      room: code,
      id: clientId(code, role),
    });
    socketRef.current = socket;

    const onOpen = () => {
      setConnected(true);
      if (helloRef.current) socket.send(JSON.stringify(helloRef.current));
    };
    const onClose = () => setConnected(false);
    const onMessage = (event: MessageEvent) => {
      const message = JSON.parse(event.data) as ServerMessage;
      if (message.t === "view") {
        offsetRef.current = message.view.serverNow - Date.now();
        setView(message.view);
      } else {
        setError(message.message);
      }
    };

    socket.addEventListener("open", onOpen);
    socket.addEventListener("close", onClose);
    socket.addEventListener("message", onMessage);
    return () => {
      socket.removeEventListener("open", onOpen);
      socket.removeEventListener("close", onClose);
      socket.removeEventListener("message", onMessage);
      socket.close();
      socketRef.current = null;
    };
  }, [code, role]);

  // A player says hello once they've typed a name. Keyed on the message's
  // text, so it is resent only when it changes, not on every render.
  const helloText = hello ? JSON.stringify(hello) : null;
  useEffect(() => {
    helloRef.current = helloText ? JSON.parse(helloText) : null;
    const socket = socketRef.current;
    if (helloText && socket?.readyState === WebSocket.OPEN) socket.send(helloText);
  }, [helloText]);

  const send = useCallback((message: ClientMessage) => {
    setError(null);
    socketRef.current?.send(JSON.stringify(message));
  }, []);

  return {
    view,
    connected,
    error,
    clearError: useCallback(() => setError(null), []),
    send,
    serverNow: useCallback(() => Date.now() + offsetRef.current, []),
  };
}

/** Seconds left until the view's deadline, updated a few times a second. */
export function useSecondsLeft(deadline: number | null, serverNow: () => number): number | null {
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    if (deadline === null) return;
    const timer = setInterval(() => setNow(serverNow()), 250);
    return () => clearInterval(timer);
  }, [deadline, serverNow]);
  if (deadline === null) return null;
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}
