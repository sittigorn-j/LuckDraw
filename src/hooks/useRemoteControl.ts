import { useCallback, useEffect, useRef, useState } from 'react';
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

export function useRemoteHost(options: {
  roomId: string;
  stageState: RemoteStageState;
  onCommand: (command: RemoteCommandType, actionId: string) => void;
}) {
  const { roomId, stageState, onCommand } = options;
  const [wsConnected, setWsConnected] = useState(false);
  const [httpConnected, setHttpConnected] = useState(false);
  const [controllerCount, setControllerCount] = useState(0);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const clientIdRef = useRef<string>(getOrCreateClientId('host'));
  const wsRef = useRef<WebSocket | null>(null);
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
      setControllerCount(0);
      return;
    }

    const clientId = clientIdRef.current;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let attempt = 0;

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
          setConnectionError(null);
          if (typeof data.controllerCount === 'number') {
            setControllerCount(data.controllerCount);
          }
          if (Array.isArray(data.commands)) {
            for (const item of data.commands) {
              if (item && typeof item === 'object') {
                const cmdObj = item as Record<string, unknown>;
                handleIncomingCommand(
                  cmdObj.command as RemoteCommandType | undefined,
                  typeof cmdObj.actionId === 'string' ? cmdObj.actionId : ''
                );
              }
            }
          }
        } else {
          setHttpConnected(false);
          if (typeof data.message === 'string') {
            setConnectionError(data.message);
          }
        }
      } catch (err) {
        if (!disposed) {
          setHttpConnected(false);
          if (err instanceof Error && err.message === 'NON_JSON_RESPONSE') {
            setConnectionError('ไม่สามารถติดต่อเซิร์ฟเวอร์รีโมทได้ (กรุณาเปิดผ่านลิงก์แอปเดียวกัน)');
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

    const scheduleHttpPoll = () => {
      if (disposed) return;
      const wsOpen = Boolean(wsRef.current && wsRef.current.readyState === WebSocket.OPEN);
      const delay = wsOpen ? 2400 : 380;
      pollTimer = window.setTimeout(async () => {
        await syncHostHttp();
        scheduleHttpPoll();
      }, delay);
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
          setConnectionError(null);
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
              setControllerCount(msg.controllerCount);
            }
          } else if (msg.type === 'command') {
            handleIncomingCommand(
              msg.command as RemoteCommandType | undefined,
              typeof msg.actionId === 'string' ? msg.actionId : ''
            );
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            setConnectionError(msg.message);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;
          setWsConnected(false);
          const delay = Math.min(5000, 1000 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connectWs, delay);
        };

        ws.onerror = () => {
          // Let onclose handle reconnect; HTTP sync stays active
        };
      } catch {
        if (!disposed) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      }
    };

    void syncHostHttp().then(() => {
      scheduleHttpPoll();
    });
    connectWs();

    return () => {
      disposed = true;
      triggerSyncRef.current = null;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      fetch('/api/remote/host-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: normalizedRoom, clientId }),
        keepalive: true,
      }).catch(() => {});
      setWsConnected(false);
      setHttpConnected(false);
      setControllerCount(0);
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
    triggerSyncRef.current?.();
  }, [stageState]);

  return {
    isConnected: wsConnected || httpConnected,
    controllerCount,
    connectionError,
  };
}

export function useRemoteController(roomId: string) {
  const [wsConnected, setWsConnected] = useState(false);
  const [httpConnected, setHttpConnected] = useState(false);
  const [hostOnline, setHostOnline] = useState(false);
  const [controllerCount, setControllerCount] = useState(0);
  const [stageState, setStageState] = useState<RemoteStageState | null>(null);
  const [serverError, setServerError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);

  const clientIdRef = useRef<string>(getOrCreateClientId('controller'));
  const wsRef = useRef<WebSocket | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);
  const lastStateUpdatedAtRef = useRef(0);

  const isConnected = wsConnected || httpConnected;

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
      setHostOnline(false);
      setControllerCount(0);
      setStageState(null);
      setServerError(null);
      return;
    }

    const clientId = clientIdRef.current;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let pollTimer: number | null = null;
    let attempt = 0;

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

    const pollHttp = async () => {
      if (disposed || pollInFlightRef.current) return;
      pollInFlightRef.current = true;
      try {
        const res = await fetch(
          `/api/remote/controller-poll?roomId=${encodeURIComponent(normalized)}&clientId=${encodeURIComponent(clientId)}`,
          { cache: 'no-store' }
        );
        const data = await parseJsonResponse(res);
        if (disposed) return;
        if (res.ok && data.ok) {
          setHttpConnected(true);
          setServerError(null);
          setHostOnline(Boolean(data.hostOnline));
          if (typeof data.controllerCount === 'number') {
            setControllerCount(data.controllerCount);
          }
          if (data.state !== undefined) {
            applyStageState(data.state);
          }
        } else {
          setHttpConnected(false);
          if (typeof data.message === 'string') {
            setServerError(data.message);
          }
        }
      } catch (err) {
        if (!disposed) {
          setHttpConnected(false);
          if (err instanceof Error && err.message === 'NON_JSON_RESPONSE') {
            setServerError('ลิงก์นี้ติดสิทธิ์การเข้าถึงหรือเปิดคนละโดเมนกับหน้าเวที (กรุณาใช้ Shared App URL เดียวกันทั้ง 2 เครื่อง)');
          } else {
            setServerError('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้ กรุณาตรวจสอบอินเทอร์เน็ต');
          }
        }
      } finally {
        pollInFlightRef.current = false;
      }
    };

    const scheduleHttpPoll = () => {
      if (disposed) return;
      const wsOpen = Boolean(wsRef.current && wsRef.current.readyState === WebSocket.OPEN);
      const delay = wsOpen ? 2800 : 450;
      pollTimer = window.setTimeout(async () => {
        await pollHttp();
        scheduleHttpPoll();
      }, delay);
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
          setServerError(null);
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
            setHostOnline(Boolean(msg.hostOnline));
            if (typeof msg.controllerCount === 'number') {
              setControllerCount(msg.controllerCount);
            }
            applyStageState(msg.state);
          } else if (msg.type === 'presence') {
            setHostOnline(Boolean(msg.hostOnline));
            if (typeof msg.controllerCount === 'number') {
              setControllerCount(msg.controllerCount);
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
          const delay = Math.min(5000, 1000 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connectWs, delay);
        };

        ws.onerror = () => {
          // HTTP polling remains active seamlessly
        };
      } catch {
        if (!disposed) {
          setWsConnected(false);
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      }
    };

    void pollHttp().then(() => {
      scheduleHttpPoll();
    });
    connectWs();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      fetch('/api/remote/controller-leave', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roomId: normalized, clientId }),
        keepalive: true,
      }).catch(() => {});
      setWsConnected(false);
      setHttpConnected(false);
      setHostOnline(false);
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

      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        try {
          ws.send(JSON.stringify({ type: 'remote:command', command, actionId }));
          // Safety fallback if WS frame is stalled through a proxy
          window.setTimeout(() => {
            setPendingActionId((cur) => {
              if (cur === actionId) {
                void sendCommandViaHttp(normalized, command, actionId);
              }
              return cur;
            });
          }, 900);
          return true;
        } catch {
          // Fall through to HTTP POST immediately
        }
      }

      void sendCommandViaHttp(normalized, command, actionId);
      return true;
    },
    [hostOnline, isConnected, roomId, sendCommandViaHttp, showFeedback]
  );

  return {
    isConnected,
    hostOnline,
    controllerCount,
    stageState,
    serverError,
    feedback,
    isSending: pendingActionId !== null,
    sendCommand,
  };
}
