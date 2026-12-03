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

export function useRemoteHost(options: {
  roomId: string;
  stageState: RemoteStageState;
  onCommand: (command: RemoteCommandType, actionId: string) => void;
}) {
  const { roomId, stageState, onCommand } = options;
  const [isConnected, setIsConnected] = useState(false);
  const [controllerCount, setControllerCount] = useState(0);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const latestStateRef = useRef<RemoteStageState>(stageState);
  const onCommandRef = useRef(onCommand);
  const processedActionsRef = useRef<Set<string>>(new Set());

  latestStateRef.current = stageState;
  onCommandRef.current = onCommand;

  useEffect(() => {
    if (!roomId || roomId.length < 4) return;
    let disposed = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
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
          setIsConnected(true);
          setConnectionError(null);
          ws.send(JSON.stringify({ type: 'join', roomId, role: 'host' }));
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
            const command = msg.command as RemoteCommandType | undefined;
            const actionId = typeof msg.actionId === 'string' ? msg.actionId : '';
            if (!command || !actionId) return;
            if (processedActionsRef.current.has(actionId)) return;
            processedActionsRef.current.add(actionId);
            if (processedActionsRef.current.size > 300) {
              const oldest = processedActionsRef.current.values().next().value;
              if (oldest) processedActionsRef.current.delete(oldest);
            }
            onCommandRef.current(command, actionId);
          } else if (msg.type === 'error' && typeof msg.message === 'string') {
            setConnectionError(msg.message);
          }
        };

        ws.onclose = () => {
          if (wsRef.current === ws) {
            wsRef.current = null;
          }
          if (disposed) return;
          setIsConnected(false);
          setControllerCount(0);
          const delay = Math.min(5000, 900 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        };

        ws.onerror = () => {
          // Let onclose trigger reconnect
        };
      } catch {
        if (!disposed) {
          setIsConnected(false);
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      setIsConnected(false);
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
  }, [stageState]);

  return {
    isConnected,
    controllerCount,
    connectionError,
  };
}

export function useRemoteController(roomId: string) {
  const [isConnected, setIsConnected] = useState(false);
  const [hostOnline, setHostOnline] = useState(false);
  const [controllerCount, setControllerCount] = useState(0);
  const [stageState, setStageState] = useState<RemoteStageState | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; isError?: boolean } | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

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
    if (normalized.length < 4) {
      setIsConnected(false);
      setHostOnline(false);
      setStageState(null);
      return;
    }

    let disposed = false;
    let reconnectTimer: number | null = null;
    let attempt = 0;

    const connect = () => {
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
          setIsConnected(true);
          ws.send(JSON.stringify({ type: 'join', roomId: normalized, role: 'controller' }));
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
            if (msg.state && typeof msg.state === 'object') {
              setStageState(msg.state as RemoteStageState);
            } else {
              setStageState(null);
            }
          } else if (msg.type === 'presence') {
            setHostOnline(Boolean(msg.hostOnline));
            if (typeof msg.controllerCount === 'number') {
              setControllerCount(msg.controllerCount);
            }
          } else if (msg.type === 'state' && msg.state && typeof msg.state === 'object') {
            setStageState(msg.state as RemoteStageState);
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
          setIsConnected(false);
          setHostOnline(false);
          const delay = Math.min(4000, 800 * Math.pow(1.4, attempt));
          attempt += 1;
          reconnectTimer = window.setTimeout(connect, delay);
        };

        ws.onerror = () => {
          // Let onclose trigger reconnect
        };
      } catch {
        if (!disposed) {
          setIsConnected(false);
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      }
    };

    connect();

    return () => {
      disposed = true;
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
        ws.close();
      }
      setIsConnected(false);
      setHostOnline(false);
    };
  }, [roomId, showFeedback]);

  const sendCommand = useCallback(
    (command: RemoteCommandType) => {
      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        showFeedback('กำลังเชื่อมต่อเซิร์ฟเวอร์ กรุณารอสักครู่', true);
        return false;
      }
      if (!hostOnline) {
        showFeedback('หน้าจอเวทีหลักยังไม่ได้เชื่อมต่อ', true);
        return false;
      }
      const actionId = `cmd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setPendingActionId(actionId);
      try {
        ws.send(JSON.stringify({ type: 'remote:command', command, actionId }));
        return true;
      } catch {
        setPendingActionId(null);
        showFeedback('ส่งคำสั่งไม่สำเร็จ กรุณาลองใหม่', true);
        return false;
      }
    },
    [hostOnline, showFeedback]
  );

  return {
    isConnected,
    hostOnline,
    controllerCount,
    stageState,
    feedback,
    isSending: pendingActionId !== null,
    sendCommand,
  };
}
