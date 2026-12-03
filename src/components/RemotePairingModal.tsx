import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  RefreshCw,
  Smartphone,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';

interface RemotePairingModalProps {
  isOpen: boolean;
  roomCode: string;
  isConnected: boolean;
  controllerCount: number;
  connectionError: string | null;
  onClose: () => void;
  onRegenerateCode: () => void;
  onSwitchToRemoteMode: () => void;
}

export const RemotePairingModal: React.FC<RemotePairingModalProps> = ({
  isOpen,
  roomCode,
  isConnected,
  controllerCount,
  connectionError,
  onClose,
  onRegenerateCode,
  onSwitchToRemoteMode,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  const remoteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?remote=${encodeURIComponent(roomCode)}`
      : `/?remote=${roomCode}`;

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    QRCode.toDataURL(remoteUrl, {
      width: 240,
      margin: 2,
      color: {
        dark: '#0B0F17',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl('');
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, remoteUrl]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isDevPreviewHost =
    typeof window !== 'undefined' && window.location.hostname.startsWith('ais-dev-');

  const copyText = async (value: string, type: 'link' | 'code') => {
    let copied = false;
    try {
      await navigator.clipboard.writeText(value);
      copied = true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = value;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      if (type === 'link') {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 2000);
      } else {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 2000);
      }
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="remote-pairing-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-[#131924]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="remote-pairing-title"
                className="font-display text-lg font-bold text-slate-900 dark:text-white"
              >
                ควบคุมการสุ่มจากเครื่องอื่น
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                สแกน QR Code หรือเปิดลิงก์บนมือถือ / แท็บเล็ต / อีกเครื่อง
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Connection Status Bar */}
        <div className="mt-4 flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-[#0B0F17]">
          <div className="flex items-center gap-2">
            {isConnected ? (
              <>
                <Wifi className="h-4 w-4 text-emerald-500" />
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  ห้องรีโมทพร้อมใช้งาน
                </span>
              </>
            ) : (
              <>
                <WifiOff className="h-4 w-4 text-amber-500" />
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  กำลังเชื่อมต่อเซิร์ฟเวอร์...
                </span>
              </>
            )}
          </div>
          <span
            className={`font-mono font-semibold tabular-nums ${
              controllerCount > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            เชื่อมต่ออยู่ {controllerCount} เครื่อง
          </span>
        </div>

        {connectionError && (
          <p className="mt-2 text-xs text-rose-600 dark:text-rose-400">{connectionError}</p>
        )}

        {/* QR Code + Room PIN */}
        <div className="mt-5 flex flex-col items-center">
          <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt={`QR Code ห้อง ${roomCode}`}
                className="h-44 w-44 rounded-lg"
              />
            ) : (
              <div className="flex h-44 w-44 items-center justify-center text-xs text-slate-400">
                กำลังสร้าง QR Code...
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center gap-2">
            <span className="text-xs text-slate-500 dark:text-slate-400">รหัสห้อง:</span>
            <button
              type="button"
              onClick={() => copyText(roomCode, 'code')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/10 px-3 py-1 font-mono text-lg font-bold tracking-widest text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
              title="คลิกเพื่อคัดลอกรหัสห้อง"
            >
              {roomCode}
              {copiedCode ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5 opacity-70" />
              )}
            </button>
            <button
              type="button"
              onClick={onRegenerateCode}
              title="สุ่มรหัสห้องใหม่"
              aria-label="สุ่มรหัสห้องใหม่"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:text-white"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Copy Remote URL */}
        <div className="mt-5 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              readOnly
              value={remoteUrl}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="ลิงก์สำหรับเปิดรีโมท"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-xs text-slate-700 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-300"
            />
            <button
              type="button"
              onClick={() => copyText(remoteUrl, 'link')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  คัดลอกแล้ว
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  คัดลอกลิงก์
                </>
              )}
            </button>
          </div>

          {isDevPreviewHost && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-800 dark:text-amber-200">
              หากเชื่อมจากมือถือหรือเครื่องอื่น กรุณาเปิดแอปผ่านลิงก์ <span className="font-semibold">Shared App</span> เดียวกันบนทั้งเครื่องเวทีและเครื่องรีโมท
            </div>
          )}

          <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
            <span>อีกเครื่องต้องใช้เป็นตัวรีโมท?</span>
            <button
              type="button"
              onClick={onSwitchToRemoteMode}
              className="font-medium text-amber-600 hover:underline dark:text-amber-400"
            >
              สลับเครื่องนี้เป็นรีโมท
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
