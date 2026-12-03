import { useCallback, useEffect, useRef, useState } from 'react';
import Peer, { type DataConnection } from 'peerjs';
import type { RemoteCommandType, RemoteStageState } from '../types/raffle';

const ROOM_STORAGE_KEY = 'luckydraw_remote_room_v1';

export function generateRoomCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

export function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
}

export function loadOrCreateHostRoomCode(): string {
  try {
    const existing = localStorage.getItem(ROOM_STORAGE_KEY);
    if (existing) {
      const normalized = normalizeRoomCode(existing);
      if (normalized.length >= 4) return normalized;
    }
  } catch {
    // Ignore storage errors
  }
  const fresh = generateRoomCode();
  try {
    localStorage.setItem(ROOM_STORAGE_KEY, fresh);
  } catch {
    // Ignore storage errors
  }
  return fresh;
}

export function saveHostRoomCode(code: string): void {
  try {
    localStorage.setItem(ROOM_STORAGE_KEY, code);
  } catch {
    // Ignore storage errors
  }
}

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws/remote`;
}

function getHostPeerId(roomId: string): string {
  return `ldraw-77a0df65-${roomId}-host`;
}

function getOrCreateClientId(role: 'host' | 'controller'): string {
  const key = `luckydraw_remote_cid_${role}_v1`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const fresh = `${role}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    sessionStorage.setItem(key, fresh);
    return fresh;
  } catch {
    return `${role}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }
}

async function parseJsonResponse(res: Response): Promise<Record<string, unknown>> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error('NON_JSON_RESPONSE');
  }
  const data = (await res.json()) as Record<string, unknown>;
  return data;
}

function validateCommandForStage(
  command: RemoteCommandType,
  state: RemoteStageState
): { ok: boolean; reason?: string } {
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
  if (command === 'NEXT_ROUND' || command === 'REDRAW_FORFEIT') {
    if (state.phase !== 'REVEALED') {
      return { ok: false, reason: 'เวทียังไม่ได้ประกาศผลรางวัล' };
    }
    return { ok: true };
  }
  return { ok: false, reason: 'คำสั่งไม่ถูกต้อง' };
}

export function useRemoteHost(options: {
  roomId: string;
  stageState: RemoteStageState;
  onCommand: (command: RemoteCommandType, actionId: string) => void;
}) {
  const { roomId, stageState, onCommand } = options;
  const [wsConnected, setWsConnected] = useState(false);
  const [httpConnected, setHttpConnected] = useState(false);
  const [p2pConnected, setP2pConnected] = useState(false);
  const [serverControllerCount, setServerControllerCount] = useState(0);
  const [p2pControllerCount, setP2pControllerCount] = useState(0);
  const [httpError, setHttpError] = useState<string | null>(null);

  const clientIdRef = useRef<string>(getOrCreateClientId('host'));
  const wsRef = useRef<WebSocket | null>(null);
  const p2pConnsRef = useRef<Map<DataConnection, string | null>>(new Map());
  const latestStateRef = useRef<RemoteStageState>(stageState);
  const onCommandRef = useRef(onCommand);
  const processedActionsRef = useRef<Set<string>>(new Set());
  const syncInFlightRef = useRef(false);
  const syncQueuedRef = useRef(false);
  const triggerSyncRef = useRef<(() => void) | null>(null);

  latestStateRef.current = stageState;
  onCommandRef.current = onCommand;

  useEffect(() => {
    const normalizedRoom = normalizeRoomCode(roomId);
    if (normalizedRoom.length < 4) {
      setWsConnected(false);
      setHttpConnected(false);
      setP2pConnected(false);
      setServerControllerCount(0);
      setP2pControllerCount(0);
      return;
    }

    const clientId = clientIdRef.current;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pollRetryTimer: number | null = null;
    let p2pRetryTimer: number | null = null;
    let pollAbort: AbortController | null = null;
    let attempt = 0;
    let p2pAttempt = 0;
    let hostPeer: Peer | null = null;

    const updateP2pCount = () => {
      const unique = new Set<string>();
      let idx = 0;
      for (const [conn, cid] of p2pConnsRef.current.entries()) {
        if (!conn.open) continue;
        unique.add(cid || `p2p-${idx++}`);
      }
      setP2pControllerCount(unique.size);
    };

    const handleIncomingCommand = (command: RemoteCommandType | undefined, actionId: string) => {
      if (!command || !actionId) return;
      if (processedActionsRef.current.has(actionId)) return;
      processedActionsRef.current.add(actionId);
      if (processedActionsRef.current.size > 300) {
        const oldest = processedActionsRef.current.values().next().value;
        if (oldest) processedActionsRef.current.delete(oldest);
      }
      onCommandRef.current(command, actionId);
    };

    const setupPeer = () => {
      if (disposed) return;
      try {
        const peer = new Peer(getHostPeerId(normalizedRoom), { debug: 0 });
        hostPeer = peer;

        peer.on('open', () => {
          if (disposed) {
            peer.destroy();
            return;
          }
          p2pAttempt = 0;
          setP2pConnected(true);
        });

        peer.on('connection', (conn) => {
          if (disposed) {
            conn.close();
            return;
          }
          p2pConnsRef.current.set(conn, null);

          conn.on('open', () => {
            if (disposed) {
              conn.close();
              return;
            }
            updateP2pCount();
            try {
              conn.send({ type: 'state', state: latestStateRef.current });
            } catch {
              // Ignore transient send error
            }
          });

          conn.on('data', (raw) => {
            if (!raw || typeof raw !== 'object') return;
            const msg = raw as Record<string, unknown>;
            if (msg.type === 'hello') {
              p2pConnsRef.current.set(
                conn,
                typeof msg.clientId === 'string' ? msg.clientId : null
              );
              updateP2pCount();
            } else if (msg.type === 'ping') {
              try {
                conn.send({ type: 'pong', state: latestStateRef.current });
              } catch {
                // Ignore
              }
            } else if (msg.type === 'remote:command') {
              const command = msg.command as RemoteCommandType | undefined;
              const actionId = typeof msg.actionId === 'string' ? msg.actionId : '';
              if (!command || !actionId) return;

              if (processedActionsRef.current.has(actionId)) {
                try {
                  conn.send({ type: 'command:ack', actionId, accepted: true });
                } catch {
                  // Ignore
                }
                return;
              }

              const validation = validateCommandForStage(command, latestStateRef.current);
              if (!validation.ok) {
                try {
                  conn.send({
                    type: 'command:ack',
                    actionId,
                    accepted: false,
                    reason: validation.reason,
                  });
                } catch {
                  // Ignore
                }
                return;
              }

              handleIncomingCommand(command, actionId);
              try {
                conn.send({ type: 'command:ack', actionId, accepted: true });
              } catch {
                // Ignore
              }
            }
          });

          const cleanupConn = () => {
            p2pConnsRef.current.delete(conn);
            updateP2pCount();
          };
          conn.on('close', cleanupConn);
          conn.on('error', cleanupConn);
        });

        peer.on('disconnected', () => {
          if (disposed) return;
          setP2pConnected(false);
          try {
            peer.reconnect();
          } catch {
            // Fall through to error/retry
          }
        });

        peer.on('error', (err) => {
          if (disposed) return;
          const errType = (err as { type?: string })?.type;
          if (errType === 'unavailable-id' || errType === 'network' || errType === 'server-error') {
            setP2pConnected(false);
            if (hostPeer === peer) {
              hostPeer = null;
              try {
                peer.destroy();
              } catch {
                // Ignore
              }
              const delay = Math.min(8000, 2200 * Math.pow(1.3, p2pAttempt));
              p2pAttempt += 1;
              if (p2pRetryTimer !== null) window.clearTimeout(p2pRetryTimer);
              p2pRetryTimer = window.setTimeout(setupPeer, delay);
            }
          }
        });
      } catch {
        if (!disposed) {
          setP2pConnected(false);
        }
      }
    };

    const processCommands = (commands: unknown) => {
      if (!Array.isArray(commands)) return;
      for (const item of commands) {
        if (item && typeof item === 'object') {
          const cmdObj = item as Record<string, unknown>;
          handleIncomingCommand(
            cmdObj.command as RemoteCommandType | undefined,
            typeof cmdObj.actionId === 'string' ? cmdObj.actionId : ''
          );
        }
      }
    };

    const syncHostHttp = async () => {
      if (disposed) return;
      if (syncInFlightRef.current) {
        syncQueuedRef.current = true;
        return;
      }
      syncInFlightRef.current = true;
      try {
        const res = await fetch('/api/remote/host-sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            roomId: normalizedRoom,
            clientId,
            state: latestStateRef.current,
          }),
        });
        const data = await parseJsonResponse(res);
        if (disposed) return;
        if (res.ok && data.ok) {
          setHttpConnected(true);
          setHttpError(null);
          if (typeof data.controllerCount === 'number') {
            setServerControllerCount(data.controllerCount);
          }
          processCommands(data.commands);
        } else {
          setHttpConnected(false);
          setHttpError(
            typeof data.message === 'string'
              ? data.message
              : 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์รีโมทได้'
          );
        }
      } catch (err) {
        if (!disposed) {
          setHttpConnected(false);
          if (err instanceof Error && err.message === 'NON_JSON_RESPONSE') {
            setHttpError('ไม่สามารถติดต่อเซิร์ฟเวอร์รีโมทได้ (กำลังใช้การเชื่อมต่อตรง P2P)');
          } else {
            setHttpError('ไม่สามารถติดต่อเซิร์ฟเวอร์รีโมทได้');
          }
        }
      } finally {
        syncInFlightRef.current = false;
        if (syncQueuedRef.current && !disposed) {
          syncQueuedRef.current = false;
          void syncHostHttp();
        }
      }
    };

    triggerSyncRef.current = () => {
      void syncHostHttp();
    };

    const runHostCommandLongPoll = async () => {
      if (disposed) return;
      pollAbort = new AbortController();
      try {
        const res = await fetch(
          `/api/remote/host-poll?roomId=${encodeURIComponent(normalizedRoom)}&clientId=${encodeURIComponent(clientId)}&wait=1`,
          { cache: 'no-store', signal: pollAbort.signal }
        );
        const data = await parseJsonResponse(res);
        if (disposed) return;
        if (res.ok && data.ok) {
          setHttpConnected(true);
          setHttpError(null);
          if (typeof data.controllerCount === 'number') {
            setServerControllerCount(data.controllerCount);
          }
          processCommands(data.commands);
          void runHostCommandLongPoll();
        } else {
          setHttpConnected(false);
          pollRetryTimer = window.setTimeout(() => void runHostCommandLongPoll(), 1200);
        }
      } catch (err) {
        if (disposed) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHttpConnected(false);
        pollRetryTimer = window.setTimeout(() => void runHostCommandLongPoll(), 1500);
      }
    };

    const connectWs = () => {
      if (disposed) return;
      try {
        const ws = new WebSocket(getWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          attempt = 0;
          setWsConnected(true);
          setHttpError(null);
          ws.send(JSON.stringify({ type: 'join', roomId: normalizedRoom, role: 'host', clientId }));
          ws.send(JSON.stringify({ type: 'host:state', state: latestStateRef.current }));
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          if (msg.type === 'joined' || msg.type === 'presence') {
            if (typeof msg.controllerCount === 'number') {
              setServerControllerCount(msg.controllerCount);
            }
          } else if (msg.type === 'command') {
            handleIncomingCommand(
              msg.command as RemoteCommandType | undefined,
              typeof msg.actionId === 'string' ? msg.actionId : ''
            );
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            setHttpError(msg.message);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;
          setWsConnected(false);
          const delay = Math.min(6000, 1200 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connectWs, delay);
        };

        ws.onerror = () => {
          // HTTP Long-Poll + PeerJS remain active
        };
      } catch {
        if (!disposed) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      }
    };

    const handleBeforeUnload = () => {
      try {
        hostPeer?.destroy();
      } catch {
        // Ignore
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    setupPeer();
    void syncHostHttp().then(() => {
      void runHostCommandLongPoll();
    });
    connectWs();

    return () => {
      disposed = true;
      window.removeEventListener('beforeunload', handleBeforeUnload);
      triggerSyncRef.current = null;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pollRetryTimer !== null) window.clearTimeout(pollRetryTimer);
      if (p2pRetryTimer !== null) window.clearTimeout(p2pRetryTimer);
      pollAbort?.abort();

      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }

      for (const conn of p2pConnsRef.current.keys()) {
        try {
          conn.close();
        } catch {
          // Ignore
        }
      }
      p2pConnsRef.current.clear();

      if (hostPeer) {
        try {
          hostPeer.destroy();
        } catch {
          // Ignore
        }
        hostPeer = null;
      }

      fetch('/api/remote/host-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: normalizedRoom, clientId }),
        keepalive: true,
      }).catch(() => {});

      setWsConnected(false);
      setHttpConnected(false);
      setP2pConnected(false);
      setServerControllerCount(0);
      setP2pControllerCount(0);
    };
  }, [roomId]);

  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify({ type: 'host:state', state: stageState }));
      } catch {
        // Ignore transient write errors
      }
    }
    for (const conn of p2pConnsRef.current.keys()) {
      if (conn.open) {
        try {
          conn.send({ type: 'state', state: stageState });
        } catch {
          // Ignore transient write errors
        }
      }
    }
    triggerSyncRef.current?.();
  }, [stageState]);

  const isConnected = wsConnected || httpConnected || p2pConnected;
  return {
    isConnected,
    controllerCount: Math.max(serverControllerCount, p2pControllerCount),
    connectionError: isConnected ? null : httpError,
  };
}

export function useRemoteController(roomId: string) {
  const [wsConnected, setWsConnected] = useState(false);
  const [httpConnected, setHttpConnected] = useState(false);
  const [p2pPeerOpen, setP2pPeerOpen] = useState(false);
  const [p2pHostOnline, setP2pHostOnline] = useState(false);
  const [serverHostOnline, setServerHostOnline] = useState(false);
  const [serverControllerCount, setServerControllerCount] = useState(0);
  const [stageState, setStageState] = useState<RemoteStageState | null>(null);
  const [httpError, setHttpError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);

  const clientIdRef = useRef<string>(getOrCreateClientId('controller'));
  const wsRef = useRef<WebSocket | null>(null);
  const p2pConnRef = useRef<DataConnection | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastStateUpdatedAtRef = useRef(0);
  const serverHostOnlineRef = useRef(false);

  serverHostOnlineRef.current = serverHostOnline;

  const isConnected = wsConnected || httpConnected || p2pPeerOpen || p2pHostOnline;
  const hostOnline = serverHostOnline || p2pHostOnline;

  const showFeedback = useCallback((text: string, isError = false) => {
    setFeedback({ text, isError });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
    }, 3200);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const normalized = normalizeRoomCode(roomId);
    lastStateUpdatedAtRef.current = 0;
    if (normalized.length < 4) {
      setWsConnected(false);
      setHttpConnected(false);
      setP2pPeerOpen(false);
      setP2pHostOnline(false);
      setServerHostOnline(false);
      setServerControllerCount(0);
      setStageState(null);
      setHttpError(null);
      return;
    }

    const clientId = clientIdRef.current;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pollRetryTimer: number | null = null;
    let p2pStartTimer: number | null = null;
    let p2pRetryTimer: number | null = null;
    let p2pHeartbeatTimer: number | null = null;
    let pollAbort: AbortController | null = null;
    let attempt = 0;
    let lastServerVersion = 0;
    let ctrlPeer: Peer | null = null;
    let p2pConnecting = false;
    let p2pStarted = false;

    const applyStageState = (nextState: unknown) => {
      if (!nextState || typeof nextState !== 'object') {
        setStageState(null);
        return;
      }
      const typed = nextState as RemoteStageState;
      const updatedAt = typeof typed.updatedAt === 'number' ? typed.updatedAt : 0;
      if (updatedAt === 0 || updatedAt >= lastStateUpdatedAtRef.current) {
        lastStateUpdatedAtRef.current = updatedAt;
        setStageState(typed);
      }
    };

    const scheduleP2pConnect = (delayMs: number) => {
      if (disposed || serverHostOnlineRef.current) return;
      if (p2pRetryTimer !== null) window.clearTimeout(p2pRetryTimer);
      p2pRetryTimer = window.setTimeout(() => {
        connectP2pHost();
      }, delayMs);
    };

    const connectP2pHost = () => {
      if (
        disposed ||
        serverHostOnlineRef.current ||
        !ctrlPeer ||
        ctrlPeer.destroyed ||
        ctrlPeer.disconnected ||
        p2pConnecting
      ) {
        return;
      }
      if (p2pConnRef.current && p2pConnRef.current.open) return;

      p2pConnecting = true;
      try {
        const conn = ctrlPeer.connect(getHostPeerId(normalized), { reliable: true });
        p2pConnRef.current = conn;

        const openTimeout = window.setTimeout(() => {
          if (!disposed && p2pConnRef.current === conn && !conn.open) {
            p2pConnecting = false;
            try {
              conn.close();
            } catch {
              // Ignore
            }
            p2pConnRef.current = null;
            setP2pHostOnline(false);
            scheduleP2pConnect(2500);
          }
        }, 7000);

        conn.on('open', () => {
          window.clearTimeout(openTimeout);
          p2pConnecting = false;
          if (disposed) {
            conn.close();
            return;
          }
          setP2pHostOnline(true);
          setHttpError(null);
          try {
            conn.send({ type: 'hello', clientId });
          } catch {
            // Ignore
          }
        });

        conn.on('data', (raw) => {
          if (!raw || typeof raw !== 'object') return;
          const msg = raw as Record<string, unknown>;
          if (msg.type === 'state' && msg.state && typeof msg.state === 'object') {
            setP2pHostOnline(true);
            applyStageState(msg.state);
          } else if (msg.type === 'pong') {
            setP2pHostOnline(true);
            if (msg.state && typeof msg.state === 'object') {
              applyStageState(msg.state);
            }
          } else if (msg.type === 'command:ack') {
            setPendingActionId((cur) => (cur === msg.actionId ? null : cur));
            if (!msg.accepted && typeof msg.reason === 'string') {
              showFeedback(msg.reason, true);
            }
          }
        });

        const handleClose = () => {
          window.clearTimeout(openTimeout);
          p2pConnecting = false;
          if (p2pConnRef.current === conn) {
            p2pConnRef.current = null;
          }
          if (!disposed) {
            setP2pHostOnline(false);
            scheduleP2pConnect(2500);
          }
        };
        conn.on('close', handleClose);
        conn.on('error', handleClose);
      } catch {
        p2pConnecting = false;
        if (!disposed) {
          setP2pHostOnline(false);
          scheduleP2pConnect(2500);
        }
      }
    };

    const ensurePeerFallbackStarted = () => {
      if (disposed || p2pStarted || serverHostOnlineRef.current) return;
      p2pStarted = true;
      try {
        const peer = new Peer({ debug: 0 });
        ctrlPeer = peer;

        peer.on('open', () => {
          if (disposed) {
            peer.destroy();
            return;
          }
          setP2pPeerOpen(true);
          connectP2pHost();
        });

        peer.on('disconnected', () => {
          if (disposed) return;
          setP2pPeerOpen(false);
          try {
            peer.reconnect();
          } catch {
            // Ignore
          }
        });

        peer.on('error', (err) => {
          if (disposed) return;
          const errType = (err as { type?: string })?.type;
          if (errType === 'peer-unavailable') {
            p2pConnecting = false;
            if (p2pConnRef.current) {
              try {
                p2pConnRef.current.close();
              } catch {
                // Ignore
              }
              p2pConnRef.current = null;
            }
            setP2pHostOnline(false);
            scheduleP2pConnect(2500);
          }
        });

        p2pHeartbeatTimer = window.setInterval(() => {
          if (disposed) return;
          const conn = p2pConnRef.current;
          if (conn && conn.open) {
            try {
              conn.send({ type: 'ping' });
            } catch {
              // Ignore
            }
          }
        }, 6000);
      } catch {
        if (!disposed) {
          setP2pPeerOpen(false);
        }
      }
    };

    const runControllerLongPoll = async () => {
      if (disposed) return;
      pollAbort = new AbortController();
      const waitFlag = lastServerVersion > 0 ? '&wait=1' : '';
      try {
        const res = await fetch(
          `/api/remote/controller-poll?roomId=${encodeURIComponent(normalized)}&clientId=${encodeURIComponent(clientId)}&sinceVersion=${lastServerVersion}${waitFlag}`,
          { cache: 'no-store', signal: pollAbort.signal }
        );
        const data = await parseJsonResponse(res);
        if (disposed) return;
        if (res.ok && data.ok) {
          setHttpConnected(true);
          setHttpError(null);
          if (typeof data.version === 'number') {
            lastServerVersion = data.version;
          }
          const online = Boolean(data.hostOnline);
          setServerHostOnline(online);
          if (typeof data.controllerCount === 'number') {
            setServerControllerCount(data.controllerCount);
          }
          if (data.state) {
            applyStageState(data.state);
          }
          if (!online && !p2pStarted && p2pStartTimer === null) {
            p2pStartTimer = window.setTimeout(() => {
              p2pStartTimer = null;
              ensurePeerFallbackStarted();
            }, 900);
          }
          void runControllerLongPoll();
        } else {
          setHttpConnected(false);
          if (typeof data.message === 'string') {
            setHttpError(data.message);
          }
          ensurePeerFallbackStarted();
          pollRetryTimer = window.setTimeout(() => void runControllerLongPoll(), 1200);
        }
      } catch (err) {
        if (disposed) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setHttpConnected(false);
        if (err instanceof Error && err.message === 'NON_JSON_RESPONSE') {
          setHttpError('ลิงก์นี้ติดสิทธิ์การเข้าถึงหรือเปิดคนละโดเมนกับหน้าเวที (กำลังเชื่อมตรง P2P)');
        } else {
          setHttpError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต');
        }
        ensurePeerFallbackStarted();
        pollRetryTimer = window.setTimeout(() => void runControllerLongPoll(), 1500);
      }
    };

    const connectWs = () => {
      if (disposed) return;
      try {
        const ws = new WebSocket(getWsUrl());
        wsRef.current = ws;

        ws.onopen = () => {
          if (disposed) {
            ws.close();
            return;
          }
          attempt = 0;
          setWsConnected(true);
          setHttpError(null);
          ws.send(
            JSON.stringify({
              type: 'join',
              roomId: normalized,
              role: 'controller',
              clientId,
            })
          );
        };

        ws.onmessage = (event) => {
          let msg: Record<string, unknown>;
          try {
            msg = JSON.parse(String(event.data)) as Record<string, unknown>;
          } catch {
            return;
          }

          if (msg.type === 'joined') {
            const online = Boolean(msg.hostOnline);
            setServerHostOnline(online);
            if (typeof msg.controllerCount === 'number') {
              setServerControllerCount(msg.controllerCount);
            }
            if (msg.state) {
              applyStageState(msg.state);
            }
            if (!online && !p2pStarted && p2pStartTimer === null) {
              p2pStartTimer = window.setTimeout(() => {
                p2pStartTimer = null;
                ensurePeerFallbackStarted();
              }, 900);
            }
          } else if (msg.type === 'presence') {
            setServerHostOnline(Boolean(msg.hostOnline));
            if (typeof msg.controllerCount === 'number') {
              setServerControllerCount(msg.controllerCount);
            }
          } else if (msg.type === 'state' && msg.state && typeof msg.state === 'object') {
            applyStageState(msg.state);
          } else if (msg.type === 'command:ack') {
            setPendingActionId((cur) => (cur === msg.actionId ? null : cur));
            if (!msg.accepted && typeof msg.reason === 'string') {
              showFeedback(msg.reason, true);
            }
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            showFeedback(msg.message, true);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;
          setWsConnected(false);
          const delay = Math.min(6000, 1200 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connectWs, delay);
        };

        ws.onerror = () => {
          // HTTP Long-Poll + PeerJS remain active
        };
      } catch {
        if (!disposed) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      }
    };

    void runControllerLongPoll();
    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pollRetryTimer !== null) window.clearTimeout(pollRetryTimer);
      if (p2pStartTimer !== null) window.clearTimeout(p2pStartTimer);
      if (p2pRetryTimer !== null) window.clearTimeout(p2pRetryTimer);
      if (p2pHeartbeatTimer !== null) window.clearInterval(p2pHeartbeatTimer);
      pollAbort?.abort();

      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }

      if (p2pConnRef.current) {
        try {
          p2pConnRef.current.close();
        } catch {
          // Ignore
        }
        p2pConnRef.current = null;
      }

      if (ctrlPeer) {
        try {
          ctrlPeer.destroy();
        } catch {
          // Ignore
        }
        ctrlPeer = null;
      }

      fetch('/api/remote/controller-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: normalized, clientId }),
        keepalive: true,
      }).catch(() => {});

      setWsConnected(false);
      setHttpConnected(false);
      setP2pPeerOpen(false);
      setP2pHostOnline(false);
      setServerHostOnline(false);
    };
  }, [roomId, showFeedback]);

  const sendCommandViaHttp = useCallback(
    async (normalizedRoom: string, command: RemoteCommandType, actionId: string) => {
      try {
        const res = await fetch('/api/remote/command', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          body: JSON.stringify({
            roomId: normalizedRoom,
            clientId: clientIdRef.current,
            command,
            actionId,
          }),
        });
        const data = await parseJsonResponse(res);
        setPendingActionId((cur) => (cur === actionId ? null : cur));
        if (!data.accepted && typeof data.reason === 'string') {
          showFeedback(data.reason, true);
        }
      } catch {
        setPendingActionId((cur) => (cur === actionId ? null : cur));
        showFeedback('ส่งคำสั่งไม่สำเร็จ กรุณาลองใหม่', true);
      }
    },
    [showFeedback]
  );

  const sendCommand = useCallback(
    (command: RemoteCommandType) => {
      const normalized = normalizeRoomCode(roomId);
      if (!isConnected || normalized.length < 4) {
        showFeedback('กำลังเชื่อมต่อเซิร์ฟเวอร์ กรุณารอสักครู่', true);
        return false;
      }
      if (!hostOnline) {
        showFeedback('หน้าจอเวทีหลักยังไม่ได้เชื่อมต่อ', true);
        return false;
      }
      const actionId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setPendingActionId(actionId);

      // 1. Prefer server relay when server sees host online (instant WS or immediate HTTP POST)
      if (serverHostOnline) {
        const ws = wsRef.current;
        if (ws && ws.readyState === WebSocket.OPEN) {
          try {
            ws.send(JSON.stringify({ type: 'remote:command', command, actionId }));
            if (httpConnected) {
              window.setTimeout(() => {
                setPendingActionId((cur) => {
                  if (cur === actionId) {
                    void sendCommandViaHttp(normalized, command, actionId);
                  }
                  return cur;
                });
              }, 350);
            }
            window.setTimeout(() => {
              setPendingActionId((cur) => (cur === actionId ? null : cur));
            }, 600);
            return true;
          } catch {
            // Fall through to HTTP POST immediately
          }
        }

        void sendCommandViaHttp(normalized, command, actionId);
        return true;
      }

      // 2. Fallback to direct PeerJS WebRTC DataChannel
      const p2pConn = p2pConnRef.current;
      if (p2pConn && p2pConn.open) {
        try {
          p2pConn.send({ type: 'remote:command', command, actionId });
          window.setTimeout(() => {
            setPendingActionId((cur) => (cur === actionId ? null : cur));
          }, 350);
          return true;
        } catch {
          // Fall through
        }
      }

      setPendingActionId(null);
      showFeedback('ส่งคำสั่งไม่สำเร็จ กรุณารอสักครู่แล้วลองใหม่', true);
      return false;
    },
    [
      hostOnline,
      httpConnected,
      isConnected,
      roomId,
      sendCommandViaHttp,
      serverHostOnline,
      showFeedback,
    ]
  );

  return {
    isConnected,
    hostOnline,
    controllerCount: Math.max(serverControllerCount, p2pHostOnline ? 1 : 0),
    stageState,
    serverError: isConnected ? null : httpError,
    feedback,
    isSending: pendingActionId !== null,
    sendCommand,
  };
}
