import { routePartykitRequest } from "partyserver";
import { SOURCES } from "./sources";

export { Room } from "./room";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Game rooms: /parties/room/<CODE>
    if (url.pathname.startsWith("/parties/room/")) {
      return (await routePartykitRequest(request, env)) ?? new Response("Not found", { status: 404 });
    }

    // How many usable posts each source has right now. Handy when tuning sources.
    if (url.pathname === "/api/sources") {
      const results = await Promise.allSettled(SOURCES.map((s) => s.fetchPosts()));
      return Response.json(
        SOURCES.map((s, i) => {
          const r = results[i];
          return r.status === "fulfilled" ? { source: s.id, posts: r.value.length } : { source: s.id, error: String(r.reason) };
        }),
      );
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
