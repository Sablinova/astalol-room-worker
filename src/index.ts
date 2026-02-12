export { RoomDurableObject } from './room';

interface Env {
  ROOM: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const upgrade = request.headers.get('Upgrade');

    // WebSocket upgrade
    if (upgrade?.toLowerCase() === 'websocket') {
      const roomKey = url.searchParams.get('roomKey');
      if (!roomKey) {
        console.warn(`[Worker] WebSocket request missing roomKey`);
        return new Response('Missing roomKey query parameter', { status: 400 });
      }
      console.log(`[Worker] WebSocket upgrade for room: ${roomKey}`);
      const id = env.ROOM.idFromName(roomKey);
      const stub = env.ROOM.get(id);
      return stub.fetch(request);
    }

    // Health check
    if (url.pathname === '/' && request.method === 'GET') {
      console.log(`[Worker] Health check OK`);
      return new Response(JSON.stringify({ status: 'ok', timestamp: Date.now() }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    console.warn(`[Worker] Unexpected request: ${request.method} ${url.pathname}`);
    return new Response('WebSocket upgrade required', { status: 426 });
  },
};
