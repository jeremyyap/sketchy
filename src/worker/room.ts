// One game room per Durable Object, addressed by its 4-letter code.
// The rules live in shared/game.ts; this class only moves messages in and
// views out, persists the game, and sets the alarm for the next deadline.

import { Server, type Connection, type ConnectionContext, type WSMessage } from "partyserver";
import {
  RuleError,
  alarmAt,
  assertCanStart,
  newGame,
  reduce,
  viewFor,
  type Action,
  type GameState,
} from "../shared/game";
import type { ClientMessage, Role, ServerMessage } from "../shared/protocol";
import { fetchBatches } from "./sources";

type ConnectionState = { role: Role };

export const ROOM_CODE = /^[A-Z]{4}$/;

export class Room extends Server<Env> {
  static options = { hibernate: true };

  private game!: GameState;

  async onStart() {
    this.game = (await this.ctx.storage.get<GameState>("game")) ?? newGame(this.name);
  }

  onConnect(connection: Connection, _ctx: ConnectionContext) {
    if (!ROOM_CODE.test(this.name)) connection.close(4000, "Unknown room code");
  }

  async onMessage(connection: Connection<ConnectionState>, raw: WSMessage) {
    let message: ClientMessage;
    try {
      message = JSON.parse(String(raw));
    } catch {
      return;
    }

    try {
      await this.handle(connection, message);
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
      this.send(connection, { t: "error", message: error.message });
      this.sendView(connection);
    }
  }

  private async handle(connection: Connection<ConnectionState>, message: ClientMessage) {
    const role = connection.state?.role;
    const asHost = () => {
      if (role !== "host") throw new RuleError("Only the host screen can do that.");
    };
    const asPlayer = () => {
      if (role !== "player") throw new RuleError("Join the game first.");
    };

    switch (message.t) {
      case "hello":
        connection.setState({ role: message.role });
        if (message.role === "player") {
          await this.apply({ type: "join", id: connection.id, name: message.name });
        } else {
          this.sendView(connection);
        }
        return;
      case "start": {
        asHost();
        assertCanStart(this.game);
        const players = this.game.players.filter((p) => p.connected).length;
        const batches = await fetchBatches(players);
        return this.apply({ type: "start", batches });
      }
      case "pick":
        asPlayer();
        return this.apply({ type: "pick", id: connection.id, post: message.post });
      case "sketch":
        asPlayer();
        return this.apply({ type: "sketch", id: connection.id, strokes: message.strokes });
      case "fake":
        asPlayer();
        return this.apply({ type: "fake", id: connection.id, text: message.text });
      case "vote":
        asPlayer();
        return this.apply({ type: "vote", id: connection.id, option: message.option });
      case "next":
        asHost();
        return this.apply({ type: "next" });
      case "again":
        asHost();
        return this.apply({ type: "again" });
    }
  }

  async onClose(connection: Connection<ConnectionState>) {
    if (connection.state?.role !== "player") return;
    // The same player may still be connected from another tab.
    for (const other of this.getConnections<ConnectionState>()) {
      if (other.id === connection.id && other !== connection && other.state?.role === "player") return;
    }
    await this.apply({ type: "disconnect", id: connection.id });
  }

  async onAlarm() {
    await this.apply({ type: "tick" });
  }

  private async apply(action: Action) {
    const next = reduce(this.game, action, { now: Date.now(), random: Math.random });
    this.game = next;
    await this.ctx.storage.put("game", next);

    const at = alarmAt(next);
    if (at === null) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(at);

    for (const connection of this.getConnections<ConnectionState>()) this.sendView(connection);
  }

  private sendView(connection: Connection<ConnectionState>) {
    const role = connection.state?.role;
    if (!role) return;
    this.send(connection, { t: "view", view: viewFor(this.game, { id: connection.id, role }, Date.now()) });
  }

  private send(connection: Connection, message: ServerMessage) {
    connection.send(JSON.stringify(message));
  }
}
