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

interface PendingHostCommand {
  command: RemoteCommandType;
  actionId: string;
}

interface WaitingHostPoll {
  res: express.Response;
  timer: ReturnType<typeof setTimeout>;
}

interface WaitingControllerPoll {
  clientId: string;
  sinceVersion: number;
  res: express.Response;
  timer: ReturnType<typeof setTimeout>;
}

interface RoomRecord {
  id: string;
  version: number;
  host: WebSocket | null;
  hostClientId: string | null;
  httpHostId: string | null;
  httpHostLastSeen: number;
  controllers: Set<WebSocket>;
  httpControllers: Map<string, number>;
  pendingHostCommands: PendingHostCommand[];
  waitingHostPolls: Set<WaitingHostPoll>;
  waitingControllerPolls: Set<WaitingControllerPoll>;
  state: RemoteStageState | null;
  processedActions: Set<string>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
}

interface ClientMeta {
  roomId: string | null;
  role: ClientRole | null;
  clientId: string | null;
  isAlive: boolean;
}

const HTTP_HOST_TTL_MS = 35_000;
const HTTP_CONTROLLER_TTL_MS = 35_000;
const LONG_POLL_TIMEOUT_MS = 18_000;

function normalizeRoomId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleaned.length < 4 || cleaned.length > 12) return null;
  return cleaned;
}

function normalizeClientId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return cleaned.length > 0 ? cleaned : null;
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

  app.use(express.json({ limit: '256kb' }));

  const rooms = new Map<string, RoomRecord>();
  const clientMeta = new WeakMap<WebSocket, ClientMeta>();

  const getOrCreateRoom = (roomId: string): RoomRecord => {
    let room = rooms.get(roomId);
    if (!room) {
      room = {
        id: roomId,
        version: 1,
        host: null,
        hostClientId: null,
        httpHostId: null,
        httpHostLastSeen: 0,
        controllers: new Set(),
        httpControllers: new Map(),
        pendingHostCommands: [],
        waitingHostPolls: new Set(),
        waitingControllerPolls: new Set(),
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

  const pruneHttpClients = (room: RoomRecord, now = Date.now()): boolean => {
    let changed = false;
    if (
      room.httpHostId &&
      room.waitingHostPolls.size === 0 &&
      now - room.httpHostLastSeen > HTTP_HOST_TTL_MS
    ) {
      room.httpHostId = null;
      room.httpHostLastSeen = 0;
      changed = true;
    }
    for (const [cid, lastSeen] of room.httpControllers.entries()) {
      let hasActiveWaiter = false;
      for (const waiter of room.waitingControllerPolls) {
        if (waiter.clientId === cid) {
          hasActiveWaiter = true;
          break;
        }
      }
      if (!hasActiveWaiter && now - lastSeen > HTTP_CONTROLLER_TTL_MS) {
        room.httpControllers.delete(cid);
        changed = true;
      }
    }
    return changed;
  };

  const isHostOnline = (room: RoomRecord, now = Date.now()): boolean => {
    pruneHttpClients(room, now);
    const wsOpen = Boolean(room.host && room.host.readyState === WebSocket.OPEN);
    const httpAlive = Boolean(
      room.waitingHostPolls.size > 0 ||
        (room.httpHostId && now - room.httpHostLastSeen <= HTTP_HOST_TTL_MS)
    );
    return wsOpen || httpAlive;
  };

  const getControllerCount = (room: RoomRecord, now = Date.now()): number => {
    pruneHttpClients(room, now);
    const uniqueIds = new Set<string>();
    let anonymousIdx = 0;
    for (const ctrl of room.controllers) {
      if (ctrl.readyState !== WebSocket.OPEN) continue;
      const meta = clientMeta.get(ctrl);
      if (meta?.clientId) {
        uniqueIds.add(meta.clientId);
      } else {
        uniqueIds.add(`ws-anon-${anonymousIdx++}`);
      }
    }
    for (const cid of room.httpControllers.keys()) {
      uniqueIds.add(cid);
    }
    for (const waiter of room.waitingControllerPolls) {
      if (waiter.clientId) uniqueIds.add(waiter.clientId);
    }
    return uniqueIds.size;
  };

  const flushWaitingControllerPolls = (room: RoomRecord): void => {
    if (room.waitingControllerPolls.size === 0) return;
    const hostOnline = isHostOnline(room);
    const controllerCount = getControllerCount(room);
    const waiters = Array.from(room.waitingControllerPolls);
    for (const waiter of waiters) {
      if (waiter.sinceVersion >= room.version) continue;
      room.waitingControllerPolls.delete(waiter);
      clearTimeout(waiter.timer);
      if (!waiter.res.headersSent) {
        waiter.res.json({
          ok: true,
          roomId: room.id,
          hostOnline,
          controllerCount,
          state: room.state,
          version: room.version,
        });
      }
    }
  };

  const flushWaitingHostPolls = (room: RoomRecord): void => {
    if (room.waitingHostPolls.size === 0 || room.pendingHostCommands.length === 0) return;
    const commands = room.pendingHostCommands.splice(0, room.pendingHostCommands.length);
    const controllerCount = getControllerCount(room);
    const waiters = Array.from(room.waitingHostPolls);
    room.waitingHostPolls.clear();
    for (const waiter of waiters) {
      clearTimeout(waiter.timer);
      if (!waiter.res.headersSent) {
        waiter.res.json({
          ok: true,
          roomId: room.id,
          hostOnline: true,
          controllerCount,
          commands,
          version: room.version,
        });
      }
    }
  };

  const scheduleCleanupIfEmpty = (room: RoomRecord): void => {
    pruneHttpClients(room);
    if (
      room.host ||
      room.httpHostId ||
      room.controllers.size > 0 ||
      room.httpControllers.size > 0 ||
      room.waitingHostPolls.size > 0 ||
      room.waitingControllerPolls.size > 0
    ) {
      return;
    }
    if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
    room.cleanupTimer = setTimeout(() => {
      const latest = rooms.get(room.id);
      if (!latest) return;
      pruneHttpClients(latest);
      if (
        !latest.host &&
        !latest.httpHostId &&
        latest.controllers.size === 0 &&
        latest.httpControllers.size === 0 &&
        latest.waitingHostPolls.size === 0 &&
        latest.waitingControllerPolls.size === 0
      ) {
        rooms.delete(room.id);
      }
    }, 120_000);
  };

  const broadcastPresence = (room: RoomRecord): void => {
    room.version += 1;
    const payload = {
      type: 'presence',
      hostOnline: isHostOnline(room),
      controllerCount: getControllerCount(room),
    };
    sendJson(room.host, payload);
    for (const ctrl of room.controllers) {
      sendJson(ctrl, payload);
    }
    flushWaitingControllerPolls(room);
  };

  const detachFromRoom = (ws: WebSocket): void => {
    const meta = clientMeta.get(ws);
    if (!meta || !meta.roomId) return;
    const room = rooms.get(meta.roomId);
    if (!room) {
      meta.roomId = null;
      meta.role = null;
      meta.clientId = null;
      return;
    }

    if (meta.role === 'host' && room.host === ws) {
      room.host = null;
      room.hostClientId = null;
    } else if (meta.role === 'controller') {
      room.controllers.delete(ws);
    }

    meta.roomId = null;
    meta.role = null;
    meta.clientId = null;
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

  const dispatchCommandToRoom = (
    room: RoomRecord,
    command: RemoteCommandType,
    actionId: string
  ): { accepted: boolean; reason?: string } => {
    if (room.processedActions.has(actionId)) {
      return { accepted: true };
    }

    if (!isHostOnline(room)) {
      return {
        accepted: false,
        reason: 'หน้าจอเวทีหลักยังไม่ได้เชื่อมต่อ',
      };
    }

    const validation = isCommandAllowed(command, room.state);
    if (!validation.ok) {
      return {
        accepted: false,
        reason: validation.reason,
      };
    }

    room.processedActions.add(actionId);
    if (room.processedActions.size > 300) {
      const oldest = room.processedActions.values().next().value;
      if (oldest) room.processedActions.delete(oldest);
    }

    // Deliver via WebSocket immediately when available AND enqueue/wake HTTP long-poll
    // (host deduplicates by actionId so cross-transport delivery stays idempotent).
    sendJson(room.host, {
      type: 'command',
      command,
      actionId,
    });

    if (
      room.httpHostId ||
      room.waitingHostPolls.size > 0 ||
      !room.host ||
      room.host.readyState !== WebSocket.OPEN
    ) {
      room.pendingHostCommands.push({ command, actionId });
      if (room.pendingHostCommands.length > 25) {
        room.pendingHostCommands.shift();
      }
      flushWaitingHostPolls(room);
    }

    return { accepted: true };
  };

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  app.post('/api/remote/host-sync', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as Record<string, unknown>;
    const roomId = normalizeRoomId(body.roomId);
    const clientId = normalizeClientId(body.clientId) || 'http-host';
    if (!roomId) {
      res.status(400).json({ ok: false, message: 'รหัสห้องไม่ถูกต้อง (ต้องมี 4-12 ตัวอักษร/ตัวเลข)' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    const wasHostOnline = isHostOnline(room);
    room.httpHostId = clientId;
    room.httpHostLastSeen = Date.now();

    let stateChanged = false;
    const state = body.state as RemoteStageState | undefined;
    if (state && typeof state === 'object') {
      room.state = state;
      stateChanged = true;
      for (const ctrl of room.controllers) {
        sendJson(ctrl, { type: 'state', state });
      }
    }

    if (!wasHostOnline) {
      broadcastPresence(room);
    } else if (stateChanged) {
      room.version += 1;
      flushWaitingControllerPolls(room);
    }

    const commands = room.pendingHostCommands.splice(0, room.pendingHostCommands.length);
    res.json({
      ok: true,
      roomId,
      hostOnline: true,
      controllerCount: getControllerCount(room),
      commands,
      version: room.version,
    });
  });

  app.get('/api/remote/host-poll', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const roomId = normalizeRoomId(req.query.roomId);
    const clientId = normalizeClientId(req.query.clientId) || 'http-host';
    const wantWait = req.query.wait === '1';
    if (!roomId) {
      res.status(400).json({ ok: false, message: 'รหัสห้องไม่ถูกต้อง (ต้องมี 4-12 ตัวอักษร/ตัวเลข)' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    const wasHostOnline = isHostOnline(room);
    room.httpHostId = clientId;
    room.httpHostLastSeen = Date.now();

    if (!wasHostOnline) {
      broadcastPresence(room);
    }

    if (room.pendingHostCommands.length > 0 || !wantWait) {
      const commands = room.pendingHostCommands.splice(0, room.pendingHostCommands.length);
      res.json({
        ok: true,
        roomId,
        hostOnline: true,
        controllerCount: getControllerCount(room),
        commands,
        version: room.version,
      });
      return;
    }

    const waiter: WaitingHostPoll = {
      res,
      timer: setTimeout(() => {
        room.waitingHostPolls.delete(waiter);
        room.httpHostLastSeen = Date.now();
        if (!res.headersSent) {
          res.json({
            ok: true,
            roomId,
            hostOnline: true,
            controllerCount: getControllerCount(room),
            commands: [],
            version: room.version,
          });
        }
      }, LONG_POLL_TIMEOUT_MS),
    };

    room.waitingHostPolls.add(waiter);
    req.on('close', () => {
      if (room.waitingHostPolls.delete(waiter)) {
        clearTimeout(waiter.timer);
        room.httpHostLastSeen = Date.now();
      }
    });
  });

  app.post('/api/remote/host-leave', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as Record<string, unknown>;
    const roomId = normalizeRoomId(body.roomId);
    const clientId = normalizeClientId(body.clientId);
    if (!roomId) {
      res.json({ ok: true });
      return;
    }
    const room = rooms.get(roomId);
    if (room && (!clientId || room.httpHostId === clientId)) {
      room.httpHostId = null;
      room.httpHostLastSeen = 0;
      for (const waiter of room.waitingHostPolls) {
        clearTimeout(waiter.timer);
        if (!waiter.res.headersSent) {
          waiter.res.json({ ok: true, commands: [], version: room.version });
        }
      }
      room.waitingHostPolls.clear();
      broadcastPresence(room);
      scheduleCleanupIfEmpty(room);
    }
    res.json({ ok: true });
  });

  app.get('/api/remote/controller-poll', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const roomId = normalizeRoomId(req.query.roomId);
    const clientId = normalizeClientId(req.query.clientId) || 'http-ctrl';
    const sinceVersionRaw = Number(req.query.sinceVersion);
    const sinceVersion = Number.isFinite(sinceVersionRaw) ? sinceVersionRaw : 0;
    const wantWait = req.query.wait === '1' && sinceVersion > 0;

    if (!roomId) {
      res.status(400).json({ ok: false, message: 'รหัสห้องไม่ถูกต้อง (ต้องมี 4-12 ตัวอักษร/ตัวเลข)' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    const hadClient = room.httpControllers.has(clientId);
    room.httpControllers.set(clientId, Date.now());

    if (!hadClient) {
      broadcastPresence(room);
    }

    const hostOnline = isHostOnline(room);
    const controllerCount = getControllerCount(room);

    if (!wantWait || sinceVersion < room.version) {
      res.json({
        ok: true,
        roomId,
        hostOnline,
        controllerCount,
        state: room.state,
        version: room.version,
      });
      return;
    }

    const waiter: WaitingControllerPoll = {
      clientId,
      sinceVersion,
      res,
      timer: setTimeout(() => {
        room.waitingControllerPolls.delete(waiter);
        room.httpControllers.set(clientId, Date.now());
        if (!res.headersSent) {
          res.json({
            ok: true,
            roomId,
            hostOnline: isHostOnline(room),
            controllerCount: getControllerCount(room),
            state: room.state,
            version: room.version,
          });
        }
      }, LONG_POLL_TIMEOUT_MS),
    };

    room.waitingControllerPolls.add(waiter);
    req.on('close', () => {
      if (room.waitingControllerPolls.delete(waiter)) {
        clearTimeout(waiter.timer);
        room.httpControllers.set(clientId, Date.now());
      }
    });
  });

  app.post('/api/remote/controller-leave', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as Record<string, unknown>;
    const roomId = normalizeRoomId(body.roomId);
    const clientId = normalizeClientId(body.clientId);
    if (!roomId || !clientId) {
      res.json({ ok: true });
      return;
    }
    const room = rooms.get(roomId);
    if (room) {
      let removed = room.httpControllers.delete(clientId);
      for (const waiter of Array.from(room.waitingControllerPolls)) {
        if (waiter.clientId === clientId) {
          room.waitingControllerPolls.delete(waiter);
          clearTimeout(waiter.timer);
          if (!waiter.res.headersSent) {
            waiter.res.json({ ok: true, version: room.version });
          }
          removed = true;
        }
      }
      if (removed) {
        broadcastPresence(room);
        scheduleCleanupIfEmpty(room);
      }
    }
    res.json({ ok: true });
  });

  app.post('/api/remote/command', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = (req.body || {}) as Record<string, unknown>;
    const roomId = normalizeRoomId(body.roomId);
    const clientId = normalizeClientId(body.clientId);
    const command = body.command as RemoteCommandType | undefined;
    const actionId = typeof body.actionId === 'string' ? body.actionId : '';

    if (!roomId || !command || !actionId) {
      res.status(400).json({ ok: false, accepted: false, reason: 'ข้อมูลคำสั่งไม่ครบถ้วน' });
      return;
    }

    const room = getOrCreateRoom(roomId);
    if (clientId) {
      room.httpControllers.set(clientId, Date.now());
    }

    const result = dispatchCommandToRoom(room, command, actionId);
    res.json({
      ok: true,
      actionId,
      accepted: result.accepted,
      reason: result.reason,
    });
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
    clientMeta.set(ws, { roomId: null, role: null, clientId: null, isAlive: true });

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
        const clientId = normalizeClientId(msg.clientId);
        if (!roomId || !role) {
          sendJson(ws, { type: 'error', message: 'รหัสห้องไม่ถูกต้อง (ต้องมี 4-12 ตัวอักษร/ตัวเลข)' });
          return;
        }

        detachFromRoom(ws);
        const room = getOrCreateRoom(roomId);
        const meta = clientMeta.get(ws) || {
          roomId: null,
          role: null,
          clientId: null,
          isAlive: true,
        };
        meta.roomId = roomId;
        meta.role = role;
        meta.clientId = clientId;
        clientMeta.set(ws, meta);

        if (role === 'host') {
          if (
            room.host &&
            room.host !== ws &&
            room.host.readyState === WebSocket.OPEN &&
            (!clientId || room.hostClientId !== clientId)
          ) {
            sendJson(room.host, {
              type: 'host:replaced',
              message: 'มีการเปิดหน้าเวทีด้วยรหัสห้องเดียวกันจากหน้าต่างอื่น',
            });
            room.host.close(4001, 'Replaced by newer host');
          }
          room.host = ws;
          room.hostClientId = clientId;
        } else {
          room.controllers.add(ws);
        }

        sendJson(ws, {
          type: 'joined',
          roomId,
          role,
          hostOnline: isHostOnline(room),
          controllerCount: getControllerCount(room),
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
        room.version += 1;
        for (const ctrl of room.controllers) {
          sendJson(ctrl, { type: 'state', state });
        }
        flushWaitingControllerPolls(room);
        return;
      }

      if (type === 'remote:command' && meta.role === 'controller') {
        const command = msg.command as RemoteCommandType | undefined;
        const actionId = typeof msg.actionId === 'string' ? msg.actionId : '';
        if (!command || !actionId) return;

        const result = dispatchCommandToRoom(room, command, actionId);
        sendJson(ws, {
          type: 'command:ack',
          actionId,
          accepted: result.accepted,
          reason: result.reason,
        });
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

    const now = Date.now();
    for (const room of rooms.values()) {
      if (pruneHttpClients(room, now)) {
        broadcastPresence(room);
        scheduleCleanupIfEmpty(room);
      }
    }
  }, 10_000);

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
