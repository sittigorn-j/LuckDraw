import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type ClientRole = 'host' | 'controller';
type RemoteCommandType =
  | 'START_DRAW'
  | 'STOP_DRAW'
  | 'NEXT_ROUND'
  | 'REDRAW_FORFEIT';

interface RemoteWinnerSummary {
  id: string;
  drawNumber: number;
  participantName: string;
  participantDetail?: string;
  participantDetail2?: string;
  prizeName: string;
  status: 'confirmed' | 'forfeited';
}

interface RemoteStageState {
  phase: 'IDLE' | 'DRAWING' | 'REVEALED';
  prizeName: string;
  remainingPrizeQty: number | null;
  drawCount: number;
  effectiveDrawCount: number;
  eligibleCount: number;
  totalCount: number;
  animationMode: 'slot' | 'spotlight' | 'wheel';
  stopMode: 'auto' | 'manual';
  isStopping: boolean;
  nextDrawNumber: number;
  winners: RemoteWinnerSummary[];
  updatedAt: number;
}

interface RoomRecord {
  id: string;
  host: WebSocket | null;
  controllers: Set<WebSocket>;
  state: RemoteStageState | null;
  processedActions: Set<string>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

interface ClientMeta {
  roomId: string | null;
  role: ClientRole | null;
  isAlive: boolean;
}

function normalizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return null;
  return cleaned;
}

function sendJson(ws: WebSocket | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore closed socket write errors
  }
}

async function startServer(): Promise<void> {
  const app = express();
  const port = Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  if (isProd) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  const rooms = new Map<string, RoomRecord>();
  const clientMeta = new WeakMap<WebSocket, ClientMeta>();

  const getOrCreateRoom = (roomId: string): RoomRecord => {
    let room = rooms.get(roomId);
    if (!room) {
      room = {
        id: roomId,
        host: null,
        controllers: new Set(),
        state: null,
        processedActions: new Set(),
        cleanupTimer: null,
      };
      rooms.set(roomId, room);
    }
    if (room.cleanupTimer) {
      clearTimeout(room.cleanupTimer);
      room.cleanupTimer = null;
    }
    return room;
  };

  const scheduleCleanupIfEmpty = (room: RoomRecord): void => {
    if (room.host || room.controllers.size > 0) return;
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    room.cleanupTimer = setTimeout(() => {
      const latest = rooms.get(room.id);
      if (latest && !latest.host && latest.controllers.size === 0) {
        rooms.delete(room.id);
      }
    }, 120_000);
  };

  const broadcastPresence = (room: RoomRecord): void => {
    const payload = {
      type: 'presence',
      hostOnline: Boolean(room.host && room.host.readyState === WebSocket.OPEN),
      controllerCount: room.controllers.size,
    };
    sendJson(room.host, payload);
    for (const ctrl of room.controllers) {
      sendJson(ctrl, payload);
    }
  };

  const detachFromRoom = (ws: WebSocket): void => {
    const meta = clientMeta.get(ws);
    if (!meta || !meta.roomId) return;
    const room = rooms.get(meta.roomId);
    if (!room) {
      meta.roomId = null;
      meta.role = null;
      return;
    }

    if (meta.role === 'host' && room.host === ws) {
      room.host = null;
    } else if (meta.role === 'controller') {
      room.controllers.delete(ws);
    }

    meta.roomId = null;
    meta.role = null;
    broadcastPresence(room);
    scheduleCleanupIfEmpty(room);
  };

  const isCommandAllowed = (
    command: RemoteCommandType,
    state: RemoteStageState | null
  ): { ok: boolean; reason?: string } => {
    if (!state) return { ok: true };
    if (command === 'START_DRAW') {
      if (state.phase === 'DRAWING') {
        return { ok: false, reason: 'เวทีกำลังสุ่มรางวัลอยู่แล้ว' };
      }
      if (state.eligibleCount <= 0 || state.effectiveDrawCount <= 0) {
        return { ok: false, reason: 'ไม่มีรายชื่อหรือของรางวัลคงเหลือสำหรับสุ่ม' };
      }
      return { ok: true };
    }
    if (command === 'STOP_DRAW') {
      if (state.phase !== 'DRAWING') {
        return { ok: false, reason: 'เวทีไม่ได้อยู่ในสถานะกำลังสุ่ม' };
      }
      if (state.stopMode !== 'manual' || state.isStopping) {
        return { ok: false, reason: 'กำลังหยุดหรือใช้โหมดหยุดอัตโนมัติ' };
      }
      return { ok: true };
    }
    if (command === 'NEXT_ROUND') {
      if (state.phase !== 'REVEALED') {
        return { ok: false, reason: 'เวทียังไม่ได้ประกาศผลรางวัล' };
      }
      return { ok: true };
    }
    if (command === 'REDRAW_FORFEIT') {
      if (state.phase !== 'REVEALED') {
        return { ok: false, reason: 'เวทียังไม่ได้ประกาศผลรางวัล' };
      }
      return { ok: true };
    }
    return { ok: false, reason: 'คำสั่งไม่ถูกต้อง' };
  };

  server.on('upgrade', (req, socket, head) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (url.pathname !== '/ws/remote') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    clientMeta.set(ws, { roomId: null, role: null, isAlive: true });

    ws.on('pong', () => {
      const meta = clientMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('message', (rawData) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = msg.type;
      if (type === 'join') {
        const roomId = normalizeRoomId(msg.roomId);
        const role: ClientRole | null =
          msg.role === 'host' ? 'host' : msg.role === 'controller' ? 'controller' : null;
        if (!roomId || !role) {
          sendJson(ws, { type: 'error', message: 'รหัสห้องไม่ถูกต้อง (ต้องมี 4-12 ตัวอักษร/ตัวเลข)' });
          return;
        }

        detachFromRoom(ws);
        const room = getOrCreateRoom(roomId);
        const meta = clientMeta.get(ws) || { roomId: null, role: null, isAlive: true };
        meta.roomId = roomId;
        meta.role = role;
        clientMeta.set(ws, meta);

        if (role === 'host') {
          if (room.host && room.host !== ws && room.host.readyState === WebSocket.OPEN) {
            sendJson(room.host, {
              type: 'host:replaced',
              message: 'มีการเปิดหน้าเวทีด้วยรหัสห้องเดียวกันจากหน้าต่างอื่น',
            });
            room.host.close(4001, 'Replaced by newer host');
          }
          room.host = ws;
        } else {
          room.controllers.add(ws);
        }

        sendJson(ws, {
          type: 'joined',
          roomId,
          role,
          hostOnline: Boolean(room.host && room.host.readyState === WebSocket.OPEN),
          controllerCount: room.controllers.size,
          state: room.state,
        });
        broadcastPresence(room);
        return;
      }

      const meta = clientMeta.get(ws);
      if (!meta || !meta.roomId || !meta.role) return;
      const room = rooms.get(meta.roomId);
      if (!room) return;

      if (type === 'host:state' && meta.role === 'host' && room.host === ws) {
        const state = msg.state as RemoteStageState | undefined;
        if (!state || typeof state !== 'object') return;
        room.state = state;
        for (const ctrl of room.controllers) {
          sendJson(ctrl, { type: 'state', state });
        }
        return;
      }

      if (type === 'remote:command' && meta.role === 'controller') {
        const command = msg.command as RemoteCommandType | undefined;
        const actionId = typeof msg.actionId === 'string' ? msg.actionId : '';
        if (!command || !actionId) return;

        if (room.processedActions.has(actionId)) {
          sendJson(ws, { type: 'command:ack', actionId, accepted: true });
          return;
        }

        if (!room.host || room.host.readyState !== WebSocket.OPEN) {
          sendJson(ws, {
            type: 'command:ack',
            actionId,
            accepted: false,
            reason: 'หน้าจอเวทีหลักยังไม่ได้เชื่อมต่อ',
          });
          return;
        }

        const validation = isCommandAllowed(command, room.state);
        if (!validation.ok) {
          sendJson(ws, {
            type: 'command:ack',
            actionId,
            accepted: false,
            reason: validation.reason,
          });
          return;
        }

        room.processedActions.add(actionId);
        if (room.processedActions.size > 300) {
          const oldest = room.processedActions.values().next().value;
          if (oldest) room.processedActions.delete(oldest);
        }

        sendJson(room.host, {
          type: 'command',
          command,
          actionId,
        });
        sendJson(ws, { type: 'command:ack', actionId, accepted: true });
      }
    });

    ws.on('close', () => {
      detachFromRoom(ws);
    });

    ws.on('error', () => {
      detachFromRoom(ws);
    });
  });

  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = clientMeta.get(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        detachFromRoom(ws);
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, 25_000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  server.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
