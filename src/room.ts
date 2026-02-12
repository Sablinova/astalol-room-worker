import { DurableObject } from 'cloudflare:workers';

interface Env {
  ROOM: DurableObjectNamespace;
}

interface SkinInfo {
  championId: string;
  skinId: string;
  baseSkinId: string;
  championName: string;
  skinName: string;
  chromaName: string;
}

interface MemberAttachment {
  puuid: string;
  skinInfo: SkinInfo;
}

interface JoinMessage {
  type: 'join';
  puuid: string;
  skinInfo: SkinInfo;
}

interface SkinMessage {
  type: 'skin';
  skinInfo: SkinInfo;
}

interface LeaveMessage {
  type: 'leave';
}

type ClientMessage = JoinMessage | SkinMessage | LeaveMessage;

export class RoomDurableObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('ping', 'pong'),
    );
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomKey = url.searchParams.get('roomKey') || 'unknown';
    console.log(`[Room:${roomKey}] New WebSocket connection`);

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string') return;
    if (message === 'pong') return;

    let msg: ClientMessage;
    try {
      msg = JSON.parse(message);
    } catch (e) {
      console.warn(`[Room] Bad JSON: ${message.substring(0, 100)}`);
      return;
    }

    switch (msg.type) {
      case 'join': {
        console.log(`[Room] JOIN puuid=${msg.puuid?.substring(0, 8)}... skin=${msg.skinInfo?.skinName || 'none'}`);
        const attachment: MemberAttachment = {
          puuid: msg.puuid,
          skinInfo: msg.skinInfo || ({} as SkinInfo),
        };
        ws.serializeAttachment(attachment);
        this.broadcastMembers();
        break;
      }
      case 'skin': {
        const existing = ws.deserializeAttachment() as MemberAttachment | null;
        if (existing) {
          console.log(`[Room] SKIN puuid=${existing.puuid?.substring(0, 8)}... → ${msg.skinInfo?.skinName || '?'} (${msg.skinInfo?.skinId || '?'})`);
          existing.skinInfo = msg.skinInfo || ({} as SkinInfo);
          ws.serializeAttachment(existing);
          this.broadcastMembers();
        } else {
          console.warn(`[Room] SKIN received but no attachment (client not joined yet?)`);
        }
        break;
      }
      case 'leave': {
        const att = ws.deserializeAttachment() as MemberAttachment | null;
        console.log(`[Room] LEAVE puuid=${att?.puuid?.substring(0, 8) || '?'}`);
        ws.close(1000, 'client left');
        break;
      }
      default: {
        console.warn(`[Room] Unknown message type: ${(msg as any).type}`);
      }
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string) {
    const att = ws.deserializeAttachment() as MemberAttachment | null;
    console.log(`[Room] CLOSE puuid=${att?.puuid?.substring(0, 8) || '?'} code=${code} reason=${reason || 'none'}`);
    this.broadcastMembers();
  }

  async webSocketError(ws: WebSocket, error: unknown) {
    const att = ws.deserializeAttachment() as MemberAttachment | null;
    console.error(`[Room] ERROR puuid=${att?.puuid?.substring(0, 8) || '?'}`, error);
    this.broadcastMembers();
  }

  private broadcastMembers() {
    const sockets = this.ctx.getWebSockets();
    const members: MemberAttachment[] = [];

    for (const ws of sockets) {
      try {
        if (ws.readyState !== WebSocket.READY_STATE_OPEN) continue;
        const att = ws.deserializeAttachment() as MemberAttachment | null;
        if (att?.puuid) {
          members.push(att);
        }
      } catch (e) {
        console.warn(`[Room] Failed to read attachment:`, e);
      }
    }

    const payload = JSON.stringify({ type: 'members', members });
    console.log(`[Room] BROADCAST ${members.length} member(s) to ${sockets.length} socket(s)`);

    for (const ws of sockets) {
      try {
        if (ws.readyState === WebSocket.READY_STATE_OPEN) {
          ws.send(payload);
        }
      } catch (e) {
        console.warn(`[Room] Failed to send to socket:`, e);
      }
    }
  }
}
