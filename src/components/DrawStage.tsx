import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import confetti from 'canvas-confetti';
import {
  Award,
  Maximize2,
  Minimize2,
  RotateCcw,
  Sparkles,
  Upload,
  Users,
  Volume2,
  VolumeX,
  Play,
  Layers,
  Grid2x2,
  CreditCard,
  Square,
  Clock,
} from 'lucide-react';
import type {
  DrawAnimationMode,
  EventBanner,
  Participant,
  Prize,
  StopMode,
  WinnerRecord,
} from '../types/raffle';
import { soundEngine } from '../utils/soundEngine';
import { StageBannerSlot } from './StageBannerSlot';

interface DrawStageProps {
  participants: Participant[];
  eligibleParticipants: Participant[];
  prizes: Prize[];
  selectedPrizeId: string | null;
  onSelectPrize: (id: string | null) => void;
  drawCount: number;
  onChangeDrawCount: (count: number) => void;
  animationMode: DrawAnimationMode;
  onChangeAnimationMode: (mode: DrawAnimationMode) => void;
  drawDurationSec: number;
  onChangeDrawDurationSec: (sec: number) => void;
  stopMode: StopMode;
  onChangeStopMode: (mode: StopMode) => void;
  excludeWinners: boolean;
  onToggleExcludeWinners: (val: boolean) => void;
  soundEnabled: boolean;
  onToggleSound: (val: boolean) => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  nextDrawNumber: number;
  banners: EventBanner[];
  activeBannerId: string | null;
  onSelectBanner: (id: string | null) => void;
  onAddBanner: (banner: EventBanner) => void;
  onUpdateBanner: (id: string, patch: Partial<EventBanner>) => void;
  onDeleteBanner: (id: string) => void;
  onRecordWinners: (winners: Participant[], prize: Prize | null) => WinnerRecord[];
  onForfeitRecord: (recordId: string) => void;
  onOpenImport: () => void;
  onLoadSample: () => void;
}

type StagePhase = 'IDLE' | 'DRAWING' | 'REVEALED';

function secureRandomInt(max: number): number {
  if (max <= 1) return 0;
  const array = new Uint32Array(1);
  const limit = Math.floor(0xffffffff / max) * max;
  let rand = 0;
  do {
    crypto.getRandomValues(array);
    rand = array[0];
  } while (rand >= limit);
  return rand % max;
}

function pickRandomWinners(pool: Participant[], count: number): Participant[] {
  const copy = [...pool];
  const picked: Participant[] = [];
  const target = Math.min(count, copy.length);
  for (let i = 0; i < target; i++) {
    const idx = secureRandomInt(copy.length);
    picked.push(copy[idx]);
    copy.splice(idx, 1);
  }
  return picked;
}

function buildReelStrip(pool: Participant[], winner: Participant, length = 42): Participant[] {
  const others = pool.filter((p) => p.id !== winner.id);
  const strip: Participant[] = [];
  for (let i = 0; i < length - 1; i++) {
    if (others.length > 0) {
      strip.push(others[secureRandomInt(others.length)]);
    } else {
      strip.push(winner);
    }
  }
  // Winner lands at index length - 1
  strip.push(winner);
  return strip;
}

export const DrawStage: React.FC<DrawStageProps> = ({
  participants,
  eligibleParticipants,
  prizes,
  selectedPrizeId,
  onSelectPrize,
  drawCount,
  onChangeDrawCount,
  animationMode,
  onChangeAnimationMode,
  drawDurationSec,
  onChangeDrawDurationSec,
  stopMode,
  onChangeStopMode,
  excludeWinners,
  onToggleExcludeWinners,
  soundEnabled,
  onToggleSound,
  isFullscreen,
  onToggleFullscreen,
  nextDrawNumber,
  banners,
  activeBannerId,
  onSelectBanner,
  onAddBanner,
  onUpdateBanner,
  onDeleteBanner,
  onRecordWinners,
  onForfeitRecord,
  onOpenImport,
  onLoadSample,
}) => {
  const [phase, setPhase] = useState<StagePhase>('IDLE');
  const [revealedRecords, setRevealedRecords] = useState<WinnerRecord[]>([]);
  const [activeWinners, setActiveWinners] = useState<Participant[]>([]);
  const [isStopping, setIsStopping] = useState(false);
  const [remainingSec, setRemainingSec] = useState<number | null>(null);

  // Slot mode state
  const [slotStrips, setSlotStrips] = useState<Participant[][]>([]);
  const [slotOffsets, setSlotOffsets] = useState<number[]>([]);
  const [slotLocked, setSlotLocked] = useState<boolean[]>([]);

  // Spotlight mode state
  const [spotlightGrid, setSpotlightGrid] = useState<Participant[]>([]);
  const [spotlightActiveIdx, setSpotlightActiveIdx] = useState<number | null>(null);
  const [spotlightTrailIdx, setSpotlightTrailIdx] = useState<number[]>([]);
  const [spotlightWinnerIndices, setSpotlightWinnerIndices] = useState<number[]>([]);

  // Cards mode state
  const [cardDisplayNames, setCardDisplayNames] = useState<Participant[]>([]);
  const [cardFlipped, setCardFlipped] = useState<boolean[]>([]);

  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const manualStopTriggerRef = useRef<(() => void) | null>(null);

  const clearAnimations = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    manualStopTriggerRef.current = null;
    setIsStopping(false);
    setRemainingSec(null);
  }, []);

  useEffect(() => {
    return () => clearAnimations();
  }, [clearAnimations]);

  useEffect(() => {
    soundEngine.setEnabled(soundEnabled);
  }, [soundEnabled]);

  const activePrize = useMemo(
    () => prizes.find((p) => p.id === selectedPrizeId) || null,
    [prizes, selectedPrizeId]
  );

  const effectiveDrawCount = useMemo(() => {
    const maxByPool = eligibleParticipants.length;
    const maxByPrize = activePrize ? activePrize.remainingQuantity : drawCount;
    return Math.max(0, Math.min(drawCount, maxByPool, maxByPrize > 0 ? maxByPrize : drawCount));
  }, [drawCount, eligibleParticipants.length, activePrize]);

  const fireCelebration = useCallback(() => {
    soundEngine.playFanfare();
    const colors = ['#F59E0B', '#FBBF24', '#10B981', '#F8FAFC'];
    confetti({
      particleCount: 75,
      angle: 60,
      spread: 62,
      origin: { x: 0.08, y: 0.65 },
      colors,
    });
    confetti({
      particleCount: 75,
      angle: 120,
      spread: 62,
      origin: { x: 0.92, y: 0.65 },
      colors,
    });
    const t = window.setTimeout(() => {
      confetti({
        particleCount: 60,
        spread: 100,
        origin: { x: 0.5, y: 0.45 },
        colors,
      });
    }, 260);
    timersRef.current.push(t);
  }, []);

  const finishDraw = useCallback(
    (winners: Participant[]) => {
      setIsStopping(false);
      setRemainingSec(null);
      manualStopTriggerRef.current = null;
      const records = onRecordWinners(winners, activePrize);
      setRevealedRecords(records);
      setPhase('REVEALED');
      fireCelebration();
    },
    [onRecordWinners, activePrize, fireCelebration]
  );

  const runSlotAnimation = useCallback(
    (winners: Participant[]) => {
      const rowHeight = winners.length === 1 ? 88 : 72;

      if (stopMode === 'auto') {
        const durationMs = Math.max(800, Math.min(60000, drawDurationSec * 1000));
        const stripLen = Math.max(36, Math.min(200, Math.round((durationMs / 1000) * 14)));
        const stagger = winners.length > 1 ? Math.min(480, Math.round(durationMs * 0.14)) : 0;
        const strips = winners.map((w, idx) =>
          buildReelStrip(eligibleParticipants, w, stripLen + idx * 5)
        );
        setSlotStrips(strips);
        setSlotOffsets(strips.map(() => 0));
        setSlotLocked(strips.map(() => false));

        const startTime = performance.now();
        const totalDuration = durationMs + (strips.length - 1) * stagger;
        const lastTickIndex = strips.map(() => -1);
        const lockedFlags = strips.map(() => false);

        const frame = (now: number) => {
          const elapsed = now - startTime;
          setRemainingSec(Math.max(0, (totalDuration - elapsed) / 1000));
          let allDone = true;

          const nextOffsets = strips.map((strip, idx) => {
            const reelDuration = durationMs + idx * stagger;
            const progress = Math.min(1, elapsed / reelDuration);
            const eased = 1 - Math.pow(1 - progress, 4.2);
            const maxOffset = (strip.length - 1) * rowHeight;
            const currentOffset = eased * maxOffset;

            const currentRowIdx = Math.floor(currentOffset / rowHeight);
            if (currentRowIdx !== lastTickIndex[idx] && progress < 1) {
              lastTickIndex[idx] = currentRowIdx;
              if (idx === 0 || lockedFlags[idx - 1]) {
                soundEngine.playTick(1 - progress * 0.5);
              }
            }

            if (progress >= 1 && !lockedFlags[idx]) {
              lockedFlags[idx] = true;
              soundEngine.playLock(idx);
              setSlotLocked([...lockedFlags]);
            }
            if (progress < 1) {
              allDone = false;
            }
            return currentOffset;
          });

          setSlotOffsets(nextOffsets);

          if (!allDone) {
            rafRef.current = requestAnimationFrame(frame);
          } else {
            const t = window.setTimeout(() => finishDraw(winners), 300);
            timersRef.current.push(t);
          }
        };

        rafRef.current = requestAnimationFrame(frame);
        return;
      }

      // Manual stop mode: continuous seamless scrolling until user presses Stop
      const cycleLen = 28;
      const baseCycles = winners.map(() => {
        const list: Participant[] = [];
        for (let i = 0; i < cycleLen; i++) {
          list.push(eligibleParticipants[secureRandomInt(eligibleParticipants.length)]);
        }
        // Append 3 extra rows so top, center, and bottom rows wrap seamlessly
        list.push(list[0], list[1], list[2]);
        return list;
      });
      setSlotStrips(baseCycles);
      setSlotOffsets(baseCycles.map(() => rowHeight));
      setSlotLocked(baseCycles.map(() => false));

      let currentOffsets = baseCycles.map((_, idx) => rowHeight + idx * rowHeight * 0.5);
      let lastFrameTime = performance.now();
      let lastTickRow = -1;
      const loopHeight = cycleLen * rowHeight;
      const spinSpeedPxPerSec = 940;

      const spinLoop = (now: number) => {
        const dt = Math.min(0.05, (now - lastFrameTime) / 1000);
        lastFrameTime = now;

        currentOffsets = currentOffsets.map(
          (off) => rowHeight + ((off - rowHeight + dt * spinSpeedPxPerSec) % loopHeight)
        );
        setSlotOffsets([...currentOffsets]);

        const rowIdx = Math.floor(currentOffsets[0] / rowHeight);
        if (rowIdx !== lastTickRow) {
          lastTickRow = rowIdx;
          soundEngine.playTick(0.85);
        }

        rafRef.current = requestAnimationFrame(spinLoop);
      };

      rafRef.current = requestAnimationFrame(spinLoop);

      manualStopTriggerRef.current = () => {
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];

        setSlotStrips(winners.map((w) => [w]));
        setSlotOffsets(winners.map(() => 0));
        setSlotLocked(winners.map(() => true));
        soundEngine.playLock(0);
        finishDraw(winners);
      };
    },
    [eligibleParticipants, finishDraw, stopMode, drawDurationSec]
  );

  const runSpotlightAnimation = useCallback(
    (winners: Participant[]) => {
      const board: Participant[] = [...eligibleParticipants];
      for (let i = board.length - 1; i > 0; i--) {
        const j = secureRandomInt(i + 1);
        [board[i], board[j]] = [board[j], board[i]];
      }

      const targetIndices = winners
        .map((w) => board.findIndex((b) => b.id === w.id))
        .filter((idx) => idx >= 0);
      setSpotlightGrid(board);
      setSpotlightWinnerIndices([]);
      setSpotlightTrailIdx([]);
      setSpotlightActiveIdx(0);

      if (stopMode === 'auto') {
        const durationMs = Math.max(800, Math.min(60000, drawDurationSec * 1000));
        const totalHops = Math.max(12, Math.min(110, Math.round(durationMs / 115)));
        const path: number[] = [];
        let prev = -1;
        for (let h = 0; h < totalHops - 1; h++) {
          let next = secureRandomInt(board.length);
          if (board.length > 1 && next === prev) {
            next = (next + 1) % board.length;
          }
          prev = next;
          path.push(next);
        }
        path.push(targetIndices[0]);

        // Normalize hop intervals so total sum matches durationMs
        const weights = Array.from({ length: totalHops - 1 }, (_, i) => {
          const p = i / Math.max(1, totalHops - 2);
          return 0.35 + Math.pow(p, 2.8) * 2.8;
        });
        const weightSum = weights.reduce((a, b) => a + b, 0) || 1;
        const delays = weights.map((w) => (w / weightSum) * durationMs);

        const startTime = performance.now();
        const countdownTimer = window.setInterval(() => {
          const left = Math.max(0, (durationMs - (performance.now() - startTime)) / 1000);
          setRemainingSec(left);
        }, 80);
        timersRef.current.push(countdownTimer as unknown as number);

        let step = 0;
        const runHop = () => {
          const currentIdx = path[step];
          setSpotlightActiveIdx(currentIdx);
          setSpotlightTrailIdx((old) => [currentIdx, ...old].slice(0, 3));
          soundEngine.playTick(1 - step / totalHops);

          if (step < path.length - 1) {
            const delay = delays[step];
            step++;
            const t = window.setTimeout(runHop, delay);
            timersRef.current.push(t);
          } else {
            window.clearInterval(countdownTimer);
            setRemainingSec(0);
            soundEngine.playLock(0);
            setSpotlightWinnerIndices(targetIndices);
            setSpotlightActiveIdx(null);
            setSpotlightTrailIdx([]);
            const t = window.setTimeout(() => finishDraw(winners), 600);
            timersRef.current.push(t);
          }
        };

        const t = window.setTimeout(runHop, 60);
        timersRef.current.push(t);
        return;
      }

      // Manual stop mode: continuous fast hopping until user clicks Stop
      let active = 0;
      let stopped = false;

      const loopHop = () => {
        if (stopped) return;
        let next = secureRandomInt(board.length);
        if (board.length > 1 && next === active) {
          next = (next + 1) % board.length;
        }
        active = next;
        setSpotlightActiveIdx(next);
        setSpotlightTrailIdx((old) => [next, ...old].slice(0, 3));
        soundEngine.playTick(0.85);
        const t = window.setTimeout(loopHop, 85);
        timersRef.current.push(t);
      };

      const startTimer = window.setTimeout(loopHop, 60);
      timersRef.current.push(startTimer);

      manualStopTriggerRef.current = () => {
        stopped = true;
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];

        soundEngine.playLock(0);
        setSpotlightWinnerIndices(targetIndices);
        setSpotlightActiveIdx(null);
        setSpotlightTrailIdx([]);
        finishDraw(winners);
      };
    },
    [eligibleParticipants, finishDraw, stopMode, drawDurationSec]
  );

  const runCardsAnimation = useCallback(
    (winners: Participant[]) => {
      setCardDisplayNames(
        winners.map(() => eligibleParticipants[secureRandomInt(eligibleParticipants.length)])
      );
      setCardFlipped(winners.map(() => false));

      const revealCards = () => {
        setCardDisplayNames(winners);
        winners.forEach((_, idx) => {
          const flipTimer = window.setTimeout(() => {
            setCardFlipped((prev) => {
              const next = [...prev];
              next[idx] = true;
              return next;
            });
            soundEngine.playLock(idx);
          }, 180 + idx * 340);
          timersRef.current.push(flipTimer);
        });

        const doneTimer = window.setTimeout(() => {
          finishDraw(winners);
        }, 180 + winners.length * 340 + 380);
        timersRef.current.push(doneTimer);
      };

      if (stopMode === 'auto') {
        const durationMs = Math.max(800, Math.min(60000, drawDurationSec * 1000));
        const flipReserve = Math.min(durationMs * 0.45, 180 + winners.length * 340);
        const shuffleBudget = Math.max(500, durationMs - flipReserve);
        const maxTicks = Math.max(8, Math.min(90, Math.round(shuffleBudget / 105)));

        const weights = Array.from({ length: maxTicks }, (_, i) => {
          const p = i / Math.max(1, maxTicks - 1);
          return 0.45 + Math.pow(p, 2.2) * 1.8;
        });
        const wSum = weights.reduce((a, b) => a + b, 0) || 1;
        const delays = weights.map((w) => (w / wSum) * shuffleBudget);

        const startTime = performance.now();
        const countdownTimer = window.setInterval(() => {
          const left = Math.max(0, (durationMs - (performance.now() - startTime)) / 1000);
          setRemainingSec(left);
        }, 80);
        timersRef.current.push(countdownTimer as unknown as number);

        let ticks = 0;
        const cycleNames = () => {
          setCardDisplayNames(
            winners.map(() => eligibleParticipants[secureRandomInt(eligibleParticipants.length)])
          );
          soundEngine.playTick(0.9 - (ticks / maxTicks) * 0.4);

          if (ticks < maxTicks - 1) {
            const delay = delays[ticks];
            ticks++;
            const t = window.setTimeout(cycleNames, delay);
            timersRef.current.push(t);
          } else {
            window.clearInterval(countdownTimer);
            setRemainingSec(0);
            revealCards();
          }
        };

        const t = window.setTimeout(cycleNames, 60);
        timersRef.current.push(t);
        return;
      }

      // Manual stop mode: rapid shuffling until Stop is clicked
      let stopped = false;
      const loopCycle = () => {
        if (stopped) return;
        setCardDisplayNames(
          winners.map(() => eligibleParticipants[secureRandomInt(eligibleParticipants.length)])
        );
        soundEngine.playTick(0.85);
        const t = window.setTimeout(loopCycle, 85);
        timersRef.current.push(t);
      };

      const startTimer = window.setTimeout(loopCycle, 60);
      timersRef.current.push(startTimer);

      manualStopTriggerRef.current = () => {
        stopped = true;
        timersRef.current.forEach((id) => window.clearTimeout(id));
        timersRef.current = [];

        setCardDisplayNames(winners);
        setCardFlipped(winners.map(() => true));
        soundEngine.playLock(0);
        finishDraw(winners);
      };
    },
    [eligibleParticipants, finishDraw, stopMode, drawDurationSec]
  );

  const startDraw = useCallback(() => {
    if (phase === 'DRAWING') return;
    if (eligibleParticipants.length === 0) return;

    const countToDraw = Math.max(1, effectiveDrawCount);
    const winners = pickRandomWinners(eligibleParticipants, countToDraw);
    if (winners.length === 0) return;

    clearAnimations();
    setRevealedRecords([]);
    setActiveWinners(winners);
    setPhase('DRAWING');
    soundEngine.playStart();

    if (animationMode === 'slot') {
      runSlotAnimation(winners);
    } else if (animationMode === 'spotlight') {
      runSpotlightAnimation(winners);
    } else {
      runCardsAnimation(winners);
    }
  }, [
    phase,
    eligibleParticipants,
    effectiveDrawCount,
    clearAnimations,
    animationMode,
    runSlotAnimation,
    runSpotlightAnimation,
    runCardsAnimation,
  ]);

  const requestManualStop = useCallback(() => {
    if (phase !== 'DRAWING' || stopMode !== 'manual' || isStopping) return;
    if (manualStopTriggerRef.current) {
      manualStopTriggerRef.current();
    }
  }, [phase, stopMode, isStopping]);

  const pendingRedrawRef = useRef(false);

  const handleForfeitAndRedraw = useCallback(
    (recordId?: string) => {
      if (recordId) {
        onForfeitRecord(recordId);
        setRevealedRecords((prev) =>
          prev.map((r) => (r.id === recordId ? { ...r, status: 'forfeited' } : r))
        );
        return;
      }
      revealedRecords.forEach((r) => onForfeitRecord(r.id));
      pendingRedrawRef.current = true;
      setRevealedRecords([]);
      setPhase('IDLE');
    },
    [revealedRecords, onForfeitRecord]
  );

  useEffect(() => {
    if (pendingRedrawRef.current && phase === 'IDLE') {
      pendingRedrawRef.current = false;
      if (eligibleParticipants.length > 0 && effectiveDrawCount > 0) {
        startDraw();
      }
    }
  }, [phase, eligibleParticipants.length, effectiveDrawCount, startDraw]);

  const handleResetToIdle = useCallback(() => {
    clearAnimations();
    setPhase('IDLE');
    setRevealedRecords([]);
    setActiveWinners([]);
  }, [clearAnimations]);

  // Keyboard shortcut: Spacebar to draw, stop manual spin, or proceed
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (phase === 'IDLE' && eligibleParticipants.length > 0 && effectiveDrawCount > 0) {
        e.preventDefault();
        soundEngine.unlock();
        startDraw();
      } else if (phase === 'DRAWING' && stopMode === 'manual' && !isStopping) {
        e.preventDefault();
        soundEngine.unlock();
        requestManualStop();
      } else if (phase === 'REVEALED') {
        e.preventDefault();
        handleResetToIdle();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    eligibleParticipants.length,
    effectiveDrawCount,
    stopMode,
    isStopping,
    startDraw,
    requestManualStop,
    handleResetToIdle,
  ]);

  const slotRowHeight = activeWinners.length === 1 ? 88 : 72;

  return (
    <div className="flex flex-col gap-6">
      {/* Stage Controls Toolbar */}
      <div className="flex flex-nowrap items-center justify-between gap-3 overflow-x-auto rounded-xl border border-slate-800 bg-[#131924] px-4 py-2.5">
        <div className="flex shrink-0 items-center gap-3">
          {/* Prize Selector */}
          <div className="flex shrink-0 items-center gap-2">
            <Award className="h-4 w-4 shrink-0 text-amber-400" />
            <select
              value={selectedPrizeId ?? ''}
              onChange={(e) => onSelectPrize(e.target.value || null)}
              disabled={phase === 'DRAWING'}
              aria-label="เลือกของรางวัลที่จะจับ"
              className="max-w-[180px] xl:max-w-[220px] rounded-lg border border-slate-700 bg-[#0B0F17] px-2.5 py-1.5 text-xs font-medium text-slate-100 focus:border-amber-400 focus:outline-none disabled:opacity-50"
            >
              <option value="">รางวัลทั่วไป (ไม่จำกัดจำนวน)</option>
              {prizes.map((p) => (
                <option key={p.id} value={p.id} disabled={p.remainingQuantity === 0}>
                  {p.name} (เหลือ {p.remainingQuantity}/{p.totalQuantity})
                </option>
              ))}
            </select>
          </div>

          <span className="h-4 w-px shrink-0 bg-slate-800" aria-hidden="true" />

          {/* Draw Count Selector */}
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="text-xs text-slate-400 whitespace-nowrap">สุ่มครั้งละ</span>
            <div className="inline-flex rounded-lg border border-slate-800 bg-[#0B0F17] p-0.5">
              {[1, 2, 3, 5].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={phase === 'DRAWING'}
                  onClick={() => onChangeDrawCount(num)}
                  className={`rounded-md px-2 py-1 font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    drawCount === num
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-white'
                  } disabled:opacity-50`}
                >
                  {num}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-400 whitespace-nowrap">คน</span>
          </div>

          <span className="h-4 w-px shrink-0 bg-slate-800" aria-hidden="true" />

          {/* Animation Mode Switcher */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-800 bg-[#0B0F17] p-0.5">
            <button
              type="button"
              disabled={phase === 'DRAWING'}
              onClick={() => onChangeAnimationMode('slot')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                animationMode === 'slot'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              สล็อตวงล้อ
            </button>
            <button
              type="button"
              disabled={phase === 'DRAWING'}
              onClick={() => onChangeAnimationMode('spotlight')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                animationMode === 'spotlight'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Grid2x2 className="h-3.5 w-3.5" />
              สปอตไลท์กริด
            </button>
            <button
              type="button"
              disabled={phase === 'DRAWING'}
              onClick={() => onChangeAnimationMode('cards')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                animationMode === 'cards'
                  ? 'bg-slate-800 text-amber-300'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              เปิดการ์ดทอง
            </button>
          </div>
        </div>

        {/* Right Stage Utilities */}
        <div className="flex shrink-0 items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={excludeWinners}
              disabled={phase === 'DRAWING'}
              onChange={(e) => onToggleExcludeWinners(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-800 accent-amber-500"
            />
            ตัดชื่อผู้ที่ได้รางวัลแล้ว
          </label>

          <button
            type="button"
            onClick={() => {
              const next = !soundEnabled;
              soundEngine.setEnabled(next);
              if (next) {
                soundEngine.unlock();
                soundEngine.playLock(2);
              }
              onToggleSound(next);
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 text-xs font-medium text-slate-300 whitespace-nowrap shrink-0 transition-colors hover:border-slate-700 hover:text-white"
            title={soundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
            aria-label={soundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-amber-400" />
                <span>เสียง: เปิด</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-slate-500" />
                <span>เสียง: ปิด</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0B0F17] px-2.5 text-xs font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-slate-700 hover:text-white"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                ออกจากจอใหญ่
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                ขึ้นจอใหญ่
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Theatrical Stage Canvas */}
      <div
        className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-[#101622] ${
          isFullscreen ? 'h-[calc(100vh-140px)]' : ''
        }`}
      >
        {/* Subtle Radial Stage Lighting */}
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              phase === 'REVEALED'
                ? 'radial-gradient(ellipse at 50% 35%, rgba(245, 158, 11, 0.16) 0%, rgba(16, 22, 34, 0) 68%)'
                : phase === 'DRAWING'
                  ? 'radial-gradient(ellipse at 50% 45%, rgba(245, 158, 11, 0.11) 0%, rgba(16, 22, 34, 0) 65%)'
                  : 'radial-gradient(ellipse at 50% 25%, rgba(245, 158, 11, 0.06) 0%, rgba(16, 22, 34, 0) 60%)',
          }}
          aria-hidden="true"
        />

        <div
          className={`relative z-10 flex flex-col ${
            isFullscreen ? 'min-h-0 flex-1 p-6 lg:p-10' : 'h-[540px] sm:h-[560px] p-5 sm:p-6 lg:p-8'
          }`}
        >
        {/* Top Stage Context Header (Clean unboxed metadata) */}
        <div className="relative z-10 shrink-0 flex flex-wrap items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span className="font-display font-semibold text-amber-400">
              {activePrize ? activePrize.name : 'รอบสุ่มรางวัลทั่วไป'}
            </span>
            {activePrize && (
              <>
                <span className="text-slate-600" aria-hidden="true">·</span>
                <span className="text-slate-400 tabular-nums">
                  คงเหลือ {activePrize.remainingQuantity} รางวัล
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-3 text-sm text-slate-400 tabular-nums">
            <span>ผู้มีสิทธิ์ลุ้น {eligibleParticipants.length.toLocaleString()} คน</span>
            <span className="text-slate-600" aria-hidden="true">/</span>
            <span>ทั้งหมด {participants.length.toLocaleString()} คน</span>
          </div>
        </div>

        {/* Center Stage Content */}
        <div
          className={`relative z-10 flex min-h-0 flex-1 flex-col ${
            phase === 'DRAWING' && participants.length > 0
              ? 'overflow-hidden pt-3 pb-1'
              : 'overflow-y-auto py-4'
          }`}
        >
          <div
            className={`w-full ${
              phase === 'DRAWING' && participants.length > 0
                ? 'flex h-full min-h-0 flex-col items-center justify-between'
                : 'flex min-h-full flex-col items-center justify-center px-3 sm:px-6'
            }`}
          >
          {/* Case 1: No participants loaded yet */}
          {participants.length === 0 ? (
            <div className="mx-auto max-w-lg text-center">
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-800 bg-[#0B0F17] text-amber-400">
                <Users className="h-8 w-8" />
              </div>
              <h2 className="font-display text-2xl font-bold text-white text-balance sm:text-3xl">
                เริ่มต้นด้วยการนำเข้ารายชื่อผู้ร่วมลุ้น
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
                อัปโหลดไฟล์ Excel (.xlsx, .xls) หรือ CSV รายชื่อพนักงาน/ผู้เข้าร่วมกิจกรรม
                ระบบจะแยกคอลัมน์ให้อัตโนมัติและพร้อมจับฉลากทันที
              </p>
              <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
                >
                  <Upload className="h-4 w-4" />
                  อัปโหลดไฟล์ Excel / CSV
                </button>
                <button
                  type="button"
                  onClick={onLoadSample}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B0F17] px-5 py-3 text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-slate-500 hover:text-white"
                >
                  ทดลองใช้รายชื่อตัวอย่าง (24 คน)
                </button>
              </div>
            </div>
          ) : eligibleParticipants.length === 0 && phase === 'IDLE' ? (
            /* Case 2: All participants have won already */
            <div className="mx-auto max-w-md text-center">
              <h2 className="font-display text-2xl font-bold text-white text-balance">
                รายชื่อผู้มีสิทธิ์ลุ้นถูกสุ่มครบทั้งหมดแล้ว
              </h2>
              <p className="mt-2.5 text-sm text-slate-400">
                คุณสามารถเพิ่มรายชื่อใหม่ นำเข้าไฟล์เพิ่มเติม หรือปิดตัวเลือก "ตัดชื่อผู้ที่ได้รางวัลแล้ว" เพื่อสุ่มซ้ำได้
              </p>
              <div className="mt-6 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onClick={onOpenImport}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 hover:bg-amber-400"
                >
                  <Upload className="h-4 w-4" />
                  เพิ่มรายชื่อ
                </button>
                <button
                  type="button"
                  onClick={() => onToggleExcludeWinners(false)}
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B0F17] px-5 py-2.5 text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 hover:border-slate-500"
                >
                  เปิดให้ผู้ชนะเดิมลุ้นซ้ำได้
                </button>
              </div>
            </div>
          ) : phase === 'IDLE' ? (
            /* Case 3: Ready to Draw */
            <div className="flex w-full max-w-3xl flex-col items-center text-center">
              <p className="text-xs font-medium tracking-wider text-slate-400 tabular-nums">
                พร้อมจับฉลากรอบที่ {nextDrawNumber} · สุ่ม {effectiveDrawCount} รางวัล
              </p>
              <h2 className="mt-3 font-display text-4xl font-bold tracking-tight text-white text-balance sm:text-5xl lg:text-6xl">
                {activePrize ? activePrize.name : 'ใครจะเป็นผู้โชคดี?'}
              </h2>
              {activePrize?.description && (
                <p className="mt-3 text-base text-slate-400">{activePrize.description}</p>
              )}

              {/* Ready Preview Strip */}
              <div className="mt-8 w-full max-w-2xl rounded-2xl border border-slate-800 bg-[#0B0F17]/90 px-6 py-6">
                {/* Stop Mode & Duration Settings */}
                <div className="flex flex-wrap items-center justify-center gap-4 border-b border-slate-800/80 pb-5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400 whitespace-nowrap">วิธีหยุดสุ่ม</span>
                    <div className="inline-flex rounded-lg border border-slate-800 bg-[#131924] p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeStopMode('auto')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          stopMode === 'auto'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        หยุดอัตโนมัติ
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeStopMode('manual')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          stopMode === 'manual'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        กดอีกครั้งเพื่อหยุด
                      </button>
                    </div>
                  </div>

                  {stopMode === 'auto' ? (
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <label
                        htmlFor="draw-duration-input"
                        className="text-xs text-slate-400 whitespace-nowrap"
                      >
                        ระยะเวลาสุ่ม
                      </label>
                      <input
                        id="draw-duration-input"
                        type="number"
                        min={1}
                        max={60}
                        step={0.5}
                        value={drawDurationSec}
                        onChange={(e) => {
                          const val = parseFloat(e.target.value);
                          if (!Number.isNaN(val)) {
                            onChangeDrawDurationSec(Math.max(1, Math.min(60, val)));
                          }
                        }}
                        className="w-16 rounded-lg border border-slate-700 bg-[#131924] px-2.5 py-1.5 text-center font-mono text-xs font-semibold text-white tabular-nums focus:border-amber-400 focus:outline-none"
                      />
                      <span className="text-xs text-slate-400 whitespace-nowrap">วินาที</span>
                      <div className="hidden items-center gap-1 sm:inline-flex">
                        {[2, 3.5, 5, 10].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => onChangeDrawDurationSec(sec)}
                            className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                              drawDurationSec === sec
                                ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                                : 'border-slate-800 bg-[#131924] text-slate-400 hover:text-white'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-400">
                      หมุนต่อเนื่องจนกว่าจะกดปุ่มหยุดหรือ Spacebar
                    </span>
                  )}
                </div>

                <div className="mt-5">
                  <button
                    type="button"
                    disabled={effectiveDrawCount === 0}
                    onPointerDown={() => soundEngine.unlock()}
                    onClick={startDraw}
                    className="inline-flex w-full items-center justify-center gap-3 rounded-xl bg-amber-500 px-8 py-4 font-display text-lg font-bold text-slate-950 shadow-lg shadow-amber-500/20 whitespace-nowrap shrink-0 transition-transform duration-150 hover:scale-[1.01] hover:bg-amber-400 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 sm:w-auto sm:min-w-[280px]"
                  >
                    <Play className="h-5 w-5 fill-current" />
                    เริ่มสุ่มผู้โชคดี ({effectiveDrawCount} คน)
                  </button>
                  <p className="mt-3 text-xs text-slate-500">
                    {stopMode === 'manual'
                      ? 'กด Spacebar เพื่อเริ่มสุ่ม และกดอีกครั้งเพื่อหยุดรับผล'
                      : 'หรือกดปุ่ม Spacebar บนคีย์บอร์ดเพื่อเริ่มจับฉลาก'}
                  </p>
                </div>
              </div>
            </div>
          ) : phase === 'DRAWING' ? (
            /* Case 4: Active Exciting Animation */
            <>
              <div className="min-h-0 w-full flex-1 overflow-y-auto px-2 py-2">
                <div className="flex min-h-full w-full flex-col items-center justify-center">
              {animationMode === 'slot' && (
                <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-center gap-5">
                  {slotStrips.map((strip, reelIdx) => {
                    const offset = slotOffsets[reelIdx] || 0;
                    const isLocked = slotLocked[reelIdx];
                    const visibleWindowHeight = slotRowHeight * 3;
                    const centerPad = slotRowHeight;
                    const singleReel = slotStrips.length === 1;

                    return (
                      <div
                        key={reelIdx}
                        className={`relative overflow-hidden rounded-2xl border bg-[#0B0F17] transition-colors duration-200 ${
                          isLocked
                            ? 'border-amber-400 shadow-lg shadow-amber-500/20'
                            : 'border-slate-700'
                        } ${singleReel ? 'w-full max-w-2xl' : 'w-full sm:w-[290px]'}`}
                        style={{ height: `${visibleWindowHeight}px` }}
                      >
                        {/* Center Golden Target Window */}
                        <div
                          className="pointer-events-none absolute inset-x-0 z-20 border-y border-amber-400/70 bg-amber-500/10"
                          style={{
                            top: `${centerPad}px`,
                            height: `${slotRowHeight}px`,
                          }}
                        />
                        {/* Top & Bottom Fade Gradients */}
                        <div
                          className="pointer-events-none absolute inset-x-0 top-0 z-10 h-16 bg-gradient-to-b from-[#0B0F17] to-transparent"
                          aria-hidden="true"
                        />
                        <div
                          className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-16 bg-gradient-to-t from-[#0B0F17] to-transparent"
                          aria-hidden="true"
                        />

                        {/* Moving Reel Strip */}
                        <div
                          className="will-change-transform"
                          style={{
                            transform: `translate3d(0, ${centerPad - offset}px, 0)`,
                          }}
                        >
                          {strip.map((person, rowIdx) => {
                            const isTargetRow = rowIdx === strip.length - 1;
                            return (
                              <div
                                key={`${person.id}-${rowIdx}`}
                                className="flex flex-col items-center justify-center px-4 text-center"
                                style={{ height: `${slotRowHeight}px` }}
                              >
                                <span
                                  className={`truncate font-display font-bold max-w-full ${
                                    singleReel ? 'text-2xl sm:text-4xl' : 'text-xl sm:text-2xl'
                                  } ${
                                    isLocked && isTargetRow ? 'text-amber-300' : 'text-slate-100'
                                  }`}
                                >
                                  {person.name}
                                </span>
                                {person.detail && (
                                  <span className="mt-0.5 truncate text-xs text-slate-400 max-w-full">
                                    {person.detail}
                                  </span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {animationMode === 'spotlight' &&
                (() => {
                  const total = spotlightGrid.length;
                  const gridLayoutClass =
                    total <= 12
                      ? 'max-w-5xl grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4'
                      : total <= 24
                        ? 'max-w-6xl grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-6'
                        : total <= 48
                          ? 'max-w-6xl grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-8'
                          : total <= 96
                            ? 'max-w-7xl grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8'
                            : 'max-w-7xl grid-cols-4 gap-1.5 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10';

                  const tileSizeClass =
                    total <= 12
                      ? 'min-h-[78px] rounded-xl px-3 py-2.5'
                      : total <= 24
                        ? 'min-h-[60px] rounded-xl px-2.5 py-2'
                        : total <= 48
                          ? 'min-h-[52px] rounded-xl px-2 py-1.5'
                          : total <= 96
                            ? 'min-h-[50px] rounded-lg px-2 py-1.5'
                            : 'min-h-[44px] rounded-lg px-1.5 py-1';

                  const nameSizeClass =
                    total <= 24
                      ? 'line-clamp-2 text-sm'
                      : total <= 48
                        ? 'line-clamp-1 text-xs sm:text-sm'
                        : total <= 96
                          ? 'line-clamp-1 text-xs'
                          : 'line-clamp-1 text-[11px] sm:text-xs';

                  const detailSizeClass =
                    total <= 24
                      ? 'mt-0.5 text-[11px]'
                      : total <= 96
                        ? 'mt-0.5 text-[10px]'
                        : 'mt-0.5 text-[9px]';

                  return (
                    <div className="mx-auto w-full">
                      <p className="mb-2.5 text-center text-xs font-medium text-slate-400 tabular-nums">
                        สปอตไลท์กริด · แสดงรายชื่อผู้มีสิทธิ์ทั้งหมด {total.toLocaleString()} คน
                      </p>
                      <div className={`mx-auto grid w-full p-1 ${gridLayoutClass}`}>
                        {spotlightGrid.map((person, idx) => {
                          const isActive = spotlightActiveIdx === idx;
                          const isWinner = spotlightWinnerIndices.includes(idx);
                          const trailRank = spotlightTrailIdx.indexOf(idx);
                          const isTrailing = trailRank > 0;

                          return (
                            <div
                              key={`${person.id}-${idx}`}
                              title={person.detail ? `${person.name} (${person.detail})` : person.name}
                              className={`flex flex-col items-center justify-center border text-center transition-transform duration-100 ${tileSizeClass} ${
                                isWinner
                                  ? 'scale-105 border-amber-400 bg-amber-500/20 text-amber-200 shadow-lg shadow-amber-500/25'
                                  : isActive
                                    ? 'scale-[1.03] border-amber-400 bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30'
                                    : isTrailing
                                      ? 'border-amber-500/40 bg-amber-500/10 text-slate-100'
                                      : 'border-slate-800 bg-[#0B0F17] text-slate-300'
                              }`}
                            >
                              <span className={`font-display font-semibold max-w-full ${nameSizeClass}`}>
                                {person.name}
                              </span>
                              {person.detail && (
                                <span
                                  className={`truncate max-w-full ${detailSizeClass} ${
                                    isActive ? 'text-slate-900/80' : 'text-slate-500'
                                  }`}
                                >
                                  {person.detail}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })()}

              {animationMode === 'cards' && (
                <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-center gap-5">
                  {cardDisplayNames.map((person, idx) => {
                    const flipped = cardFlipped[idx];
                    const singleCard = cardDisplayNames.length === 1;
                    return (
                      <div
                        key={idx}
                        className={`perspective-1000 ${
                          singleCard ? 'h-60 w-full max-w-md' : 'h-48 w-64'
                        }`}
                      >
                        <div
                          className={`preserve-3d relative h-full w-full transition-transform duration-500 ${
                            flipped ? 'rotate-y-180' : ''
                          }`}
                        >
                          {/* Front Shuffling Face */}
                          <div className="backface-hidden absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-amber-500/40 bg-[#0B0F17] p-6 text-center">
                            <span className="font-mono text-xs text-amber-400 tabular-nums">
                              กำลังสับรายชื่อ #{idx + 1}
                            </span>
                            <div
                              className={`mt-3 font-display font-bold text-slate-100 ${
                                singleCard ? 'text-3xl' : 'text-xl'
                              }`}
                            >
                              {person?.name}
                            </div>
                          </div>

                          {/* Back Revealed Face */}
                          <div className="backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-center rounded-2xl border-2 border-amber-400 bg-gradient-to-b from-amber-500/20 to-[#0B0F17] p-6 text-center shadow-xl shadow-amber-500/20">
                            <span className="font-mono text-xs font-semibold text-amber-300">
                              ผู้โชคดี #{idx + 1}
                            </span>
                            <div
                              className={`mt-2 font-display font-bold text-white ${
                                singleCard ? 'text-3xl sm:text-4xl' : 'text-xl sm:text-2xl'
                              }`}
                            >
                              {person?.name}
                            </div>
                            {person?.detail && (
                              <span className="mt-1.5 text-sm text-amber-200/80">
                                {person.detail}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

                </div>
              </div>

              {/* Drawing Controls / Countdown Footer (always pinned inside fixed stage) */}
              <div className="mt-4 shrink-0 flex flex-col items-center justify-center text-center">
                {stopMode === 'manual' ? (
                  <>
                    <button
                      type="button"
                      disabled={isStopping}
                      onPointerDown={() => soundEngine.unlock()}
                      onClick={requestManualStop}
                      className="inline-flex items-center justify-center gap-2.5 rounded-xl bg-rose-500 px-8 py-3.5 font-display text-base font-bold text-white shadow-lg shadow-rose-500/25 whitespace-nowrap shrink-0 transition-transform duration-150 hover:scale-[1.02] hover:bg-rose-400 active:scale-[0.98] disabled:cursor-not-allowed disabled:bg-amber-500 disabled:text-slate-950 disabled:opacity-90"
                    >
                      <Square className="h-4 w-4 fill-current" />
                      {isStopping ? 'กำลังชะลอเพื่อล็อกผู้โชคดี...' : 'กดเพื่อหยุดสุ่ม'}
                    </button>
                    {!isStopping && (
                      <p className="mt-2 text-xs text-slate-400">
                        หรือกดปุ่ม Spacebar เพื่อหยุดสุ่มและดูผลรางวัล
                      </p>
                    )}
                  </>
                ) : (
                  remainingSec !== null && (
                    <p className="font-mono text-xs text-slate-400 tabular-nums">
                      กำลังสุ่มผู้โชคดี · เหลือ {remainingSec.toFixed(1)} วินาที
                    </p>
                  )
                )}
              </div>
            </>
          ) : (
            /* Case 5: REVEALED Winner Celebration */
            <div className="mx-auto flex w-full max-w-4xl flex-col items-center text-center">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-amber-400">
                <Sparkles className="h-4 w-4" />
                ขอแสดงความยินดีกับผู้โชคดี
              </div>

              {revealedRecords.length === 1 ? (
                <div className="mt-5 w-full max-w-2xl rounded-2xl border border-amber-400/60 bg-[#0B0F17] px-8 py-10 shadow-2xl shadow-amber-500/15">
                  <div className="font-mono text-xs text-slate-400 tabular-nums">
                    ผู้โชคดีลำดับที่ #{revealedRecords[0].drawNumber} · {revealedRecords[0].prizeName}
                  </div>
                  <h2 className="mt-3 font-display text-4xl font-bold tracking-tight text-amber-300 text-balance sm:text-5xl lg:text-6xl">
                    {revealedRecords[0].participantName}
                  </h2>
                  {revealedRecords[0].participantDetail && (
                    <p className="mt-3 text-lg text-slate-300">
                      {revealedRecords[0].participantDetail}
                    </p>
                  )}
                </div>
              ) : (
                <div className="mt-6 grid w-full grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {revealedRecords.map((rec) => {
                    const forfeited = rec.status === 'forfeited';
                    return (
                      <div
                        key={rec.id}
                        className={`flex flex-col justify-between rounded-xl border p-5 text-left transition-colors ${
                          forfeited
                            ? 'border-slate-800 bg-[#0B0F17]/50 opacity-55'
                            : 'border-amber-400/50 bg-[#0B0F17] shadow-lg shadow-amber-500/10'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between text-xs text-slate-400 tabular-nums">
                            <span>ลำดับที่ #{rec.drawNumber}</span>
                            {forfeited && <span className="text-rose-400">สละสิทธิ์</span>}
                          </div>
                          <h3 className="mt-2 font-display text-xl font-bold text-amber-300">
                            {rec.participantName}
                          </h3>
                          {rec.participantDetail && (
                            <p className="mt-1 text-sm text-slate-400">{rec.participantDetail}</p>
                          )}
                        </div>
                        {!forfeited && (
                          <button
                            type="button"
                            onClick={() => handleForfeitAndRedraw(rec.id)}
                            className="mt-4 self-start text-xs font-medium text-slate-400 underline-offset-4 hover:text-rose-300 hover:underline"
                          >
                            ทำเครื่องหมายสละสิทธิ์
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Post-Reveal Actions */}
              <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={handleResetToIdle}
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
                >
                  จับรางวัลรอบถัดไป
                </button>
                {eligibleParticipants.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleForfeitAndRedraw()}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#0B0F17] px-5 py-3 text-sm font-medium text-slate-200 whitespace-nowrap shrink-0 transition-colors hover:border-rose-500/60 hover:text-rose-200"
                  >
                    <RotateCcw className="h-4 w-4" />
                    สละสิทธิ์ &amp; สุ่มใหม่ทันที
                  </button>
                )}
              </div>
              <p className="mt-3 text-xs text-slate-500">
                กด Spacebar เพื่อเตรียมสุ่มรอบถัดไป
              </p>
            </div>
          )}
          </div>
        </div>
        </div>

        {/* Bottom Stage Event Banner Slot */}
        <StageBannerSlot
          banners={banners}
          activeBannerId={activeBannerId}
          isDrawing={phase === 'DRAWING'}
          onSelectBanner={onSelectBanner}
          onAddBanner={onAddBanner}
          onUpdateBanner={onUpdateBanner}
          onDeleteBanner={onDeleteBanner}
        />
      </div>
    </div>
  );
};
