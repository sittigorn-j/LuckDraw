import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Monitor,
  Moon,
  Play,
  RotateCcw,
  Smartphone,
  Sparkles,
  Square,
  Sun,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { ThemeMode } from '../types/raffle';
import { normalizeRoomCode, useRemoteController } from '../hooks/useRemoteControl';

interface RemoteControllerViewProps {
  initialRoomCode: string;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
  onExitRemote: () => void;
}

const MODE_LABELS: Record<'slot' | 'spotlight' | 'wheel', string> = {
  slot: 'สล็อตวงล้อ',
  spotlight: 'สปอตไลท์กริด',
  wheel: 'วงล้อหมุน',
};

export const RemoteControllerView: React.FC<RemoteControllerViewProps> = ({
  initialRoomCode,
  themeMode,
  onChangeThemeMode,
  onExitRemote,
}) => {
  const [activeRoomCode, setActiveRoomCode] = useState<string>(() =>
    normalizeRoomCode(initialRoomCode)
  );
  const [draftCode, setDraftCode] = useState<string>(() =>
    normalizeRoomCode(initialRoomCode)
  );
  const [isEditingRoom, setIsEditingRoom] = useState<boolean>(
    normalizeRoomCode(initialRoomCode).length < 4
  );
  const [confirmForfeit, setConfirmForfeit] = useState(false);

  const {
    isConnected,
    hostOnline,
    controllerCount,
    stageState,
    serverError,
    feedback,
    isSending,
    sendCommand,
  } = useRemoteController(activeRoomCode);

  useEffect(() => {
    setConfirmForfeit(false);
  }, [stageState?.phase, stageState?.nextDrawNumber]);

  useEffect(() => {
    if (!confirmForfeit) return;
    const t = window.setTimeout(() => setConfirmForfeit(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmForfeit]);

  const applyRoomCode = (code: string) => {
    const cleaned = normalizeRoomCode(code);
    if (cleaned.length < 4) return;
    setActiveRoomCode(cleaned);
    setDraftCode(cleaned);
    setIsEditingRoom(false);
    const url = new URL(window.location.href);
    url.searchParams.set('remote', cleaned);
    window.history.replaceState({}, '', url.toString());
  };

  useEffect(() => {
    if (!isEditingRoom) return;
    const cleaned = normalizeRoomCode(draftCode);
    if (cleaned.length !== 6 || cleaned === activeRoomCode) return;
    const t = window.setTimeout(() => {
      applyRoomCode(cleaned);
    }, 450);
    return () => window.clearTimeout(t);
  }, [draftCode, activeRoomCode, isEditingRoom]);

  const handleRoomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    applyRoomCode(draftCode);
  };

  const canDraw =
    Boolean(hostOnline && stageState) &&
    stageState!.phase === 'IDLE' &&
    stageState!.eligibleCount > 0 &&
    stageState!.effectiveDrawCount > 0;

  return (
    <div className="flex min-h-screen flex-col bg-[#F5F7FA] text-slate-900 transition-colors duration-150 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Compact Remote Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800 dark:bg-[#0B0F17]/95">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Smartphone className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate font-display text-sm font-bold text-slate-900 dark:text-white">
                รีโมทคุมเวทีจับฉลาก
              </h1>
              <p className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                ห้อง: {activeRoomCode || 'ยังไม่ระบุ'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onChangeThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              aria-label={themeMode === 'dark' ? 'สลับเป็นโหมดกลางวัน' : 'สลับเป็นโหมดกลางคืน'}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-600 transition-colors hover:text-slate-900 dark:border-slate-800 dark:bg-[#131924] dark:text-slate-300 dark:hover:text-white"
            >
              {themeMode === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>
            <button
              type="button"
              onClick={onExitRemote}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#131924] dark:text-slate-300 dark:hover:text-white"
            >
              <Monitor className="h-3.5 w-3.5" />
              หน้าเวทีหลัก
            </button>
          </div>
        </div>
      </header>

      {/* Main Controller Body */}
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-4 py-5">
        {/* Connection Status & Room Switcher */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {isConnected && hostOnline ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <Wifi className="h-3.5 w-3.5" />
                  เชื่อมต่อเวทีแล้ว
                </span>
              ) : isConnected ? (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-700 dark:text-amber-300">
                  <Wifi className="h-3.5 w-3.5" />
                  รอหน้าจอเวทีเปิดห้อง
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-700 dark:text-rose-300">
                  <WifiOff className="h-3.5 w-3.5" />
                  {serverError ? 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้' : 'กำลังเชื่อมต่อ...'}
                </span>
              )}
              {isConnected && controllerCount > 1 && (
                <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                  ({controllerCount} รีโมท)
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => {
                setDraftCode(activeRoomCode);
                setIsEditingRoom((prev) => !prev);
              }}
              className="text-xs font-medium text-amber-600 hover:underline whitespace-nowrap shrink-0 dark:text-amber-400"
            >
              {isEditingRoom ? 'ยกเลิก' : 'เปลี่ยนรหัสห้อง'}
            </button>
          </div>

          {isEditingRoom && (
            <form onSubmit={handleRoomSubmit} className="mt-3 flex items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={12}
                value={draftCode}
                onChange={(e) => setDraftCode(normalizeRoomCode(e.target.value))}
                placeholder="กรอกรหัสห้อง 6 หลัก เช่น 482910"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm font-semibold tracking-wider text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#0B0F17] dark:text-white dark:focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={normalizeRoomCode(draftCode).length < 4}
                className="rounded-xl bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400 disabled:opacity-45"
              >
                เชื่อมต่อ
              </button>
            </form>
          )}
        </section>

        {/* Live Stage Info */}
        {hostOnline && stageState ? (
          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                  <Award className="h-3.5 w-3.5 shrink-0" />
                  <span>ของรางวัลที่จะจับรอบที่ {stageState.nextDrawNumber}</span>
                </div>
                <h2 className="mt-1 truncate font-display text-xl font-bold text-slate-900 dark:text-white">
                  {stageState.prizeName}
                </h2>
              </div>
              {stageState.remainingPrizeQty !== null && (
                <span className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs font-semibold text-slate-700 tabular-nums whitespace-nowrap shrink-0 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200">
                  เหลือ {stageState.remainingPrizeQty}
                </span>
              )}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-center dark:border-slate-800">
              <div className="rounded-xl bg-slate-50 px-2 py-2 dark:bg-[#0B0F17]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">สุ่มครั้งละ</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                  {stageState.drawCount} คน
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 dark:bg-[#0B0F17]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">มีสิทธิ์ลุ้น</div>
                <div className="mt-0.5 font-mono text-sm font-bold text-slate-900 tabular-nums dark:text-white">
                  {stageState.eligibleCount.toLocaleString()}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 px-2 py-2 dark:bg-[#0B0F17]">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">รูปแบบ</div>
                <div className="mt-0.5 truncate text-xs font-semibold text-slate-900 dark:text-white">
                  {MODE_LABELS[stageState.animationMode]}
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/70 p-6 text-center dark:border-slate-700 dark:bg-[#131924]/70">
            <Users className="h-10 w-10 text-slate-400 dark:text-slate-500" />
            <h2 className="mt-3 font-display text-lg font-bold text-slate-900 dark:text-white">
              {serverError
                ? 'เชื่อมต่อเซิร์ฟเวอร์รีโมทไม่สำเร็จ'
                : activeRoomCode.length >= 4
                  ? `กำลังรอหน้าจอเวที (ห้อง ${activeRoomCode})`
                  : 'กรุณากรอกรหัสห้องจากหน้าจอเวที'}
            </h2>
            {serverError ? (
              <p className="mt-2 max-w-sm text-sm text-rose-600 dark:text-rose-300">
                {serverError}
              </p>
            ) : (
              <div className="mt-3 max-w-sm space-y-1.5 text-left text-xs text-slate-600 dark:text-slate-300">
                <p>1. เปิดแท็บ <span className="font-semibold text-slate-900 dark:text-white">&quot;เวทีจับฉลาก&quot;</span> บนคอมพิวเตอร์หลักค้างไว้</p>
                <p>2. ตรวจสอบว่ารหัสห้องตรงกัน (<span className="font-mono font-bold text-amber-600 dark:text-amber-400">{activeRoomCode || '-'}</span>)</p>
              </div>
            )}
            {!isEditingRoom && (
              <button
                type="button"
                onClick={() => {
                  setDraftCode(activeRoomCode);
                  setIsEditingRoom(true);
                }}
                className="mt-4 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-amber-500 hover:text-amber-600 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:text-amber-400"
              >
                เปลี่ยนรหัสห้อง
              </button>
            )}
          </section>
        )}

        {/* Feedback Banner */}
        {feedback && (
          <div
            role="status"
            className={`rounded-xl border px-4 py-2.5 text-center text-xs font-medium ${
              feedback.isError
                ? 'border-rose-300 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-200'
                : 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {/* Primary Tactile Control Zone */}
        {hostOnline && stageState && (
          <section className="flex flex-1 flex-col justify-center gap-3">
            {stageState.phase === 'IDLE' && (
              <div className="flex flex-col gap-3">
                <button
                  type="button"
                  disabled={!canDraw || isSending}
                  onClick={() => sendCommand('START_DRAW')}
                  className="flex min-h-[176px] w-full flex-col items-center justify-center gap-3 rounded-3xl bg-amber-500 px-6 py-8 text-slate-950 shadow-xl shadow-amber-500/25 transition-transform active:scale-[0.98] hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-slate-950/10">
                    <Play className="h-8 w-8 fill-current" />
                  </div>
                  <span className="font-display text-2xl font-bold">
                    กดเพื่อเริ่มสุ่ม
                  </span>
                  <span className="text-sm font-medium text-slate-900/80">
                    {stageState.eligibleCount === 0
                      ? 'ไม่มีรายชื่อผู้มีสิทธิ์ลุ้น'
                      : stageState.effectiveDrawCount === 0
                        ? 'ของรางวัลนี้หมดแล้ว'
                        : `สุ่ม ${stageState.effectiveDrawCount} รางวัล · ${stageState.stopMode === 'manual' ? 'กดหยุดเอง' : 'หยุดอัตโนมัติ'}`}
                  </span>
                </button>
              </div>
            )}

            {stageState.phase === 'DRAWING' && (
              <div className="flex flex-col gap-3">
                {stageState.stopMode === 'manual' ? (
                  <button
                    type="button"
                    disabled={stageState.isStopping || isSending}
                    onClick={() => sendCommand('STOP_DRAW')}
                    className="flex min-h-[176px] w-full flex-col items-center justify-center gap-3 rounded-3xl bg-rose-500 px-6 py-8 text-white shadow-xl shadow-rose-500/25 transition-transform active:scale-[0.98] hover:bg-rose-400 disabled:cursor-not-allowed disabled:bg-amber-500 disabled:text-slate-950 disabled:opacity-90"
                  >
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/15">
                      <Square className="h-7 w-7 fill-current" />
                    </div>
                    <span className="font-display text-2xl font-bold">
                      {stageState.isStopping ? 'กำลังชะลอเพื่อล็อกผู้โชคดี...' : 'กดเพื่อหยุดสุ่ม'}
                    </span>
                    <span className="text-sm font-medium text-white/85">
                      แตะปุ่มนี้เพื่อหยุดและประกาศผลรางวัลบนเวที
                    </span>
                  </button>
                ) : (
                  <div className="flex min-h-[168px] w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-amber-400/70 bg-amber-500/10 px-6 py-8 text-center">
                    <Sparkles className="h-9 w-9 animate-pulse text-amber-500 dark:text-amber-400" />
                    <div className="font-display text-xl font-bold text-slate-900 dark:text-white">
                      กำลังสุ่มรายชื่อบนหน้าจอหลัก...
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      ระบบตั้งค่าหยุดอัตโนมัติไว้ กรุณารอสักครู่
                    </p>
                  </div>
                )}
              </div>
            )}

            {stageState.phase === 'REVEALED' && (
              <div className="flex flex-col gap-3">
                {/* Winner Preview for MC */}
                <div className="rounded-2xl border border-amber-400/60 bg-white p-4 shadow-sm dark:border-amber-400/50 dark:bg-[#131924]">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-amber-600 dark:text-amber-400">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>ผู้โชคดีล่าสุด ({stageState.winners.length} คน)</span>
                  </div>
                  <div className="mt-3 max-h-56 space-y-2 overflow-y-auto">
                    {stageState.winners.map((w) => (
                      <div
                        key={w.id}
                        className={`rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-center dark:border-slate-800 dark:bg-[#0B0F17] ${
                          w.status === 'forfeited' ? 'opacity-50' : ''
                        }`}
                      >
                        <div className="font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                          ลำดับที่ #{w.drawNumber}
                          {w.status === 'forfeited' ? ' · สละสิทธิ์' : ''}
                        </div>
                        <div className="mt-0.5 font-display text-lg font-bold text-amber-600 dark:text-amber-300">
                          {w.participantName}
                        </div>
                        {w.participantDetail && (
                          <div className="text-xs text-slate-700 dark:text-slate-200">
                            {w.participantDetail}
                          </div>
                        )}
                        {w.participantDetail2 && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {w.participantDetail2}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* Next Round Button */}
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() => sendCommand('NEXT_ROUND')}
                  className="flex min-h-[84px] w-full items-center justify-center gap-2.5 rounded-2xl bg-amber-500 px-6 py-4 font-display text-xl font-bold text-slate-950 shadow-lg shadow-amber-500/20 transition-transform active:scale-[0.98] hover:bg-amber-400 disabled:opacity-50"
                >
                  จับรางวัลรอบถัดไป
                </button>

                {/* Forfeit & Redraw (2-tap safety) */}
                {stageState.eligibleCount > 0 && (
                  <button
                    type="button"
                    disabled={isSending}
                    onClick={() => {
                      if (!confirmForfeit) {
                        setConfirmForfeit(true);
                        return;
                      }
                      setConfirmForfeit(false);
                      sendCommand('REDRAW_FORFEIT');
                    }}
                    className={`flex items-center justify-center gap-2 rounded-2xl border px-5 py-3.5 text-sm font-semibold transition-colors ${
                      confirmForfeit
                        ? 'border-rose-500 bg-rose-500 text-white hover:bg-rose-400'
                        : 'border-slate-300 bg-white text-slate-700 hover:border-rose-500/60 hover:text-rose-600 dark:border-slate-700 dark:bg-[#131924] dark:text-slate-200 dark:hover:text-rose-300'
                    }`}
                  >
                    <RotateCcw className="h-4 w-4" />
                    {confirmForfeit
                      ? 'แตะอีกครั้งเพื่อยืนยันสละสิทธิ์และสุ่มใหม่'
                      : 'สละสิทธิ์ & สุ่มใหม่ทันที'}
                  </button>
                )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
