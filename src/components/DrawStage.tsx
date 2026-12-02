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
  Sun,
  Moon,
} from 'lucide-react';
import type {
  DrawAnimationMode,
  EventBanner,
  Participant,
  Prize,
  StopMode,
  ThemeMode,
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
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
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

interface BuiltReelStrip {
  strip: Participant[];
  startIndex: number;
  targetIndex: number;
}

function buildReelStrip(
  pool: Participant[],
  winner: Participant,
  spinLength = 42,
  trailingCount = 5
): BuiltReelStrip {
  const others = pool.filter((p) => p.id !== winner.id);
  const pickRandomOther = (prevId?: string): Participant => {
    if (others.length === 0) return winner;
    if (others.length === 1) return others[0];
    let candidate = others[secureRandomInt(others.length)];
    if (prevId && candidate.id === prevId) {
      const idx = others.findIndex((p) => p.id === candidate.id);
      candidate = others[(idx + 1) % others.length];
    }
    return candidate;
  };

  const strip: Participant[] = [];
  // 1 leading row + spinLength rows before the winner so top & bottom slots are always filled
  for (let i = 0; i < spinLength; i++) {
    const prev = strip[strip.length - 1];
    strip.push(pickRandomOther(prev?.id));
  }

  const targetIndex = strip.length;
  strip.push(winner);

  // Trailing rows after the winner so the reel does not appear pre-locked at the end
  for (let i = 0; i < trailingCount; i++) {
    const prev = strip[strip.length - 1];
    strip.push(pickRandomOther(prev?.id));
  }

  return {
    strip,
    startIndex: 1,
    targetIndex,
  };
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
  themeMode,
  onChangeThemeMode,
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
  const [slotTargetIndices, setSlotTargetIndices] = useState<number[]>([]);
  const [slotOffsets, setSlotOffsets] = useState<number[]>([]);
  const [slotLocked, setSlotLocked] = useState<boolean[]>([]);
  const [slotRowHeight, setSlotRowHeight] = useState<number>(72);

  // Spotlight mode state
  const [spotlightGrid, setSpotlightGrid] = useState<Participant[]>([]);
  const [spotlightActiveIdx, setSpotlightActiveIdx] = useState<number | null>(null);
  const [spotlightTrailIdx, setSpotlightTrailIdx] = useState<number[]>([]);
  const [spotlightWinnerIndices, setSpotlightWinnerIndices] = useState<number[]>([]);
  const spotlightBoxRef = useRef<HTMLDivElement | null>(null);
  const [spotlightBoxSize, setSpotlightBoxSize] = useState<{ width: number; height: number }>({
    width: 1180,
    height: 315,
  });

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

  useEffect(() => {
    if (phase !== 'DRAWING' || animationMode !== 'spotlight') return;
    const el = spotlightBoxRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setSpotlightBoxSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [phase, animationMode, isFullscreen, spotlightGrid.length]);

  const [bgImgError, setBgImgError] = useState(false);

  const activeBanner = useMemo(
    () => banners.find((b) => b.id === activeBannerId) || null,
    [banners, activeBannerId]
  );

  useEffect(() => {
    setBgImgError(false);
  }, [activeBanner?.id, activeBanner?.imageDataUrl]);

  const isBackgroundMode = Boolean(
    activeBanner && !bgImgError && activeBanner.displayMode === 'background'
  );
  const bgDimPercent = activeBanner?.bgOpacity ?? 55;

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
      const rowHeight =
        winners.length === 1
          ? isFullscreen
            ? 124
            : 96
          : winners.length > 5
            ? isFullscreen
              ? 82
              : 54
            : isFullscreen
              ? 98
              : 78;
      setSlotRowHeight(rowHeight);

      if (stopMode === 'auto') {
        const durationMs = Math.max(800, Math.min(60000, drawDurationSec * 1000));
        const stripLen = Math.max(36, Math.min(200, Math.round((durationMs / 1000) * 14)));
        const stagger =
          winners.length > 1
            ? winners.length > 5
              ? Math.min(200, Math.round((durationMs * 0.28) / (winners.length - 1)))
              : Math.min(480, Math.round(durationMs * 0.14))
            : 0;
        const builtReels = winners.map((w, idx) =>
          buildReelStrip(eligibleParticipants, w, stripLen + idx * (winners.length > 5 ? 3 : 5), 5)
        );
        const strips = builtReels.map((r) => r.strip);
        const startOffsets = builtReels.map((r) => r.startIndex * rowHeight);
        const targetOffsets = builtReels.map((r) => r.targetIndex * rowHeight);

        setSlotStrips(strips);
        setSlotTargetIndices(builtReels.map((r) => r.targetIndex));
        setSlotOffsets(startOffsets);
        setSlotLocked(strips.map(() => false));

        const startTime = performance.now();
        const totalDuration = durationMs + (strips.length - 1) * stagger;
        const lastTickIndex = strips.map(() => -1);
        const lockedFlags = strips.map(() => false);

        const frame = (now: number) => {
          const elapsed = now - startTime;
          setRemainingSec(Math.max(0, (totalDuration - elapsed) / 1000));
          let allDone = true;

          const nextOffsets = strips.map((_, idx) => {
            const reelDuration = durationMs + idx * stagger;
            const progress = Math.min(1, elapsed / reelDuration);
            const eased = 1 - Math.pow(1 - progress, 4.2);
            const startOff = startOffsets[idx];
            const targetOff = targetOffsets[idx];
            const currentOffset = startOff + eased * (targetOff - startOff);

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
      setSlotTargetIndices(baseCycles.map(() => -1));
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
        setSlotTargetIndices(winners.map(() => 0));
        setSlotOffsets(winners.map(() => 0));
        setSlotLocked(winners.map(() => true));
        soundEngine.playLock(0);
        finishDraw(winners);
      };
    },
    [eligibleParticipants, finishDraw, stopMode, drawDurationSec, isFullscreen]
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

      const flipStepMs = winners.length > 5 ? 160 : 340;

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
          }, 180 + idx * flipStepMs);
          timersRef.current.push(flipTimer);
        });

        const doneTimer = window.setTimeout(() => {
          finishDraw(winners);
        }, 180 + winners.length * flipStepMs + 380);
        timersRef.current.push(doneTimer);
      };

      if (stopMode === 'auto') {
        const durationMs = Math.max(800, Math.min(60000, drawDurationSec * 1000));
        const flipReserve = Math.min(durationMs * 0.45, 180 + winners.length * flipStepMs);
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

  // Keyboard & presenter pointer shortcuts: Spacebar, PageDown, ArrowRight, Enter
  useEffect(() => {
    const POINTER_CODES = new Set(['Space', 'PageDown', 'ArrowRight', 'Enter', 'NumpadEnter']);
    const POINTER_KEYS = new Set([' ', 'Spacebar', 'PageDown', 'ArrowRight', 'Enter']);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!POINTER_CODES.has(e.code) && !POINTER_KEYS.has(e.key)) return;
      if (document.querySelector('[role="dialog"]')) return;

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
        if (target?.tagName === 'BUTTON') target.blur();
        soundEngine.unlock();
        startDraw();
      } else if (phase === 'DRAWING') {
        e.preventDefault();
        if (stopMode === 'manual' && !isStopping) {
          if (target?.tagName === 'BUTTON') target.blur();
          soundEngine.unlock();
          requestManualStop();
        }
      } else if (phase === 'REVEALED') {
        e.preventDefault();
        if (target?.tagName === 'BUTTON') target.blur();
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

  return (
    <div className="flex flex-col gap-6">
      {/* Stage Controls Toolbar */}
      <div className="flex flex-nowrap items-center justify-between gap-3 overflow-x-auto rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
        <div className="flex shrink-0 items-center gap-3">
          {/* Prize Selector */}
          <div className="flex shrink-0 items-center gap-2">
            <Award className="h-4 w-4 shrink-0 text-amber-500 dark:text-amber-400" />
            <select
              value={selectedPrizeId ?? ''}
              onChange={(e) => onSelectPrize(e.target.value || null)}
              disabled={phase === 'DRAWING'}
              aria-label="เลือกของรางวัลที่จะจับ"
              className="max-w-[180px] xl:max-w-[220px] rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:border-amber-500 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-100 dark:focus:border-amber-400"
            >
              <option value="">รางวัลทั่วไป (ไม่จำกัดจำนวน)</option>
              {prizes.map((p) => (
                <option key={p.id} value={p.id} disabled={p.remainingQuantity === 0}>
                  {p.name} (เหลือ {p.remainingQuantity}/{p.totalQuantity})
                </option>
              ))}
            </select>
          </div>

          <span className="h-4 w-px shrink-0 bg-slate-200 dark:bg-slate-800" aria-hidden="true" />

          {/* Draw Count Selector */}
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">สุ่มครั้งละ</span>
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#0B0F17]">
              {[1, 2, 3, 5, 10].map((num) => (
                <button
                  key={num}
                  type="button"
                  disabled={phase === 'DRAWING'}
                  onClick={() => onChangeDrawCount(num)}
                  className={`rounded-md px-2 py-1 font-mono text-xs font-semibold tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                    drawCount === num
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  } disabled:opacity-50`}
                >
                  {num}
                </button>
              ))}
            </div>
            <span className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">คน</span>
          </div>

          <span className="h-4 w-px shrink-0 bg-slate-200 dark:bg-slate-800" aria-hidden="true" />

          {/* Animation Mode Switcher */}
          <div className="flex shrink-0 items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#0B0F17]">
            <button
              type="button"
              disabled={phase === 'DRAWING'}
              onClick={() => onChangeAnimationMode('slot')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                animationMode === 'slot'
                  ? 'bg-white text-amber-600 shadow-xs dark:bg-slate-800 dark:text-amber-300 dark:shadow-none'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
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
                  ? 'bg-white text-amber-600 shadow-xs dark:bg-slate-800 dark:text-amber-300 dark:shadow-none'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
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
                  ? 'bg-white text-amber-600 shadow-xs dark:bg-slate-800 dark:text-amber-300 dark:shadow-none'
                  : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              เปิดการ์ดทอง
            </button>
          </div>
        </div>

        {/* Right Stage Utilities */}
        <div className="flex shrink-0 items-center gap-2.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600 whitespace-nowrap shrink-0 dark:text-slate-300">
            <input
              type="checkbox"
              checked={excludeWinners}
              disabled={phase === 'DRAWING'}
              onChange={(e) => onToggleExcludeWinners(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-slate-300 bg-white accent-amber-500 dark:border-slate-600 dark:bg-slate-800"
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
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300 dark:hover:border-slate-700 dark:hover:text-white"
            title={soundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
            aria-label={soundEnabled ? 'ปิดเสียงเอฟเฟกต์' : 'เปิดเสียงเอฟเฟกต์'}
          >
            {soundEnabled ? (
              <>
                <Volume2 className="h-3.5 w-3.5 text-amber-500 dark:text-amber-400" />
                <span>เสียง: เปิด</span>
              </>
            ) : (
              <>
                <VolumeX className="h-3.5 w-3.5 text-slate-400 dark:text-slate-500" />
                <span>เสียง: ปิด</span>
              </>
            )}
          </button>

          {isFullscreen && (
            <button
              type="button"
              onClick={() => onChangeThemeMode(themeMode === 'dark' ? 'light' : 'dark')}
              title={themeMode === 'dark' ? 'สลับเป็นโหมดกลางวัน' : 'สลับเป็นโหมดกลางคืน'}
              aria-label={themeMode === 'dark' ? 'สลับเป็นโหมดกลางวัน' : 'สลับเป็นโหมดกลางคืน'}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:border-slate-700 dark:hover:text-white"
            >
              {themeMode === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>กลางวัน</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span>กลางคืน</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onToggleFullscreen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:border-slate-700 dark:hover:text-white"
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
        className={`relative flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#101622] dark:shadow-none ${
          isFullscreen ? 'h-[calc(100vh-140px)]' : ''
        }`}
      >
        {/* Full-Stage Background Image Layer */}
        {isBackgroundMode && activeBanner && (
          <div
            className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
            aria-hidden="true"
          >
            <img
              src={activeBanner.imageDataUrl}
              alt=""
              referrerPolicy="no-referrer"
              onError={() => setBgImgError(true)}
              className={`h-full w-full ${
                activeBanner.fitMode === 'contain' ? 'object-contain' : 'object-cover'
              }`}
            />
            <div
              className="absolute inset-0 transition-colors duration-200"
              style={{
                backgroundColor:
                  themeMode === 'dark'
                    ? `rgba(11, 15, 23, ${bgDimPercent / 100})`
                    : `rgba(255, 255, 255, ${bgDimPercent / 100})`,
              }}
            />
          </div>
        )}

        {/* Subtle Radial Stage Lighting */}
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            background:
              phase === 'REVEALED'
                ? 'radial-gradient(ellipse at 50% 35%, rgba(245, 158, 11, 0.16) 0%, rgba(245, 158, 11, 0) 68%)'
                : phase === 'DRAWING'
                  ? 'radial-gradient(ellipse at 50% 45%, rgba(245, 158, 11, 0.11) 0%, rgba(245, 158, 11, 0) 65%)'
                  : 'radial-gradient(ellipse at 50% 25%, rgba(245, 158, 11, 0.07) 0%, rgba(245, 158, 11, 0) 60%)',
          }}
          aria-hidden="true"
        />

        <div
          className={`relative z-10 flex flex-col ${
            isFullscreen ? 'min-h-0 flex-1 p-6 lg:p-10' : 'h-[540px] sm:h-[560px] p-5 sm:p-6 lg:p-8'
          }`}
        >
        {/* Top Stage Context Header (Clean unboxed metadata) */}
        <div
          className={`relative z-10 shrink-0 flex flex-wrap items-center justify-between gap-4 border-b pb-4 ${
            isBackgroundMode
              ? 'border-slate-300/60 dark:border-white/15'
              : 'border-slate-200 dark:border-slate-800/80'
          }`}
        >
          <div className="flex flex-wrap items-center gap-2.5 text-sm">
            <span
              className={`font-display font-semibold ${
                isBackgroundMode
                  ? 'text-amber-700 drop-shadow-xs dark:text-amber-300'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {activePrize ? activePrize.name : 'รอบสุ่มรางวัลทั่วไป'}
            </span>
            {activePrize && (
              <>
                <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                <span
                  className={`tabular-nums ${
                    isBackgroundMode
                      ? 'text-slate-700 dark:text-slate-200'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  คงเหลือ {activePrize.remainingQuantity} รางวัล
                </span>
              </>
            )}
          </div>

          <div
            className={`flex items-center gap-3 text-sm tabular-nums ${
              isBackgroundMode
                ? 'font-medium text-slate-800 dark:text-slate-200'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            <span>ผู้มีสิทธิ์ลุ้น {eligibleParticipants.length.toLocaleString()} คน</span>
            <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">/</span>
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
              <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 text-amber-500 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-amber-400">
                <Users className="h-8 w-8" />
              </div>
              <h2 className="font-display text-2xl font-bold text-slate-900 text-balance sm:text-3xl dark:text-white">
                เริ่มต้นด้วยการนำเข้ารายชื่อผู้ร่วมลุ้น
              </h2>
              <p
                className={`mt-3 text-sm leading-relaxed sm:text-base ${
                  isBackgroundMode
                    ? 'text-slate-700 dark:text-slate-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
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
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-slate-400 hover:text-slate-900 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:border-slate-500 dark:hover:text-white"
                >
                  ทดลองใช้รายชื่อตัวอย่าง (24 คน)
                </button>
              </div>
            </div>
          ) : eligibleParticipants.length === 0 && phase === 'IDLE' ? (
            /* Case 2: All participants have won already */
            <div className="mx-auto max-w-md text-center">
              <h2 className="font-display text-2xl font-bold text-slate-900 text-balance dark:text-white">
                รายชื่อผู้มีสิทธิ์ลุ้นถูกสุ่มครบทั้งหมดแล้ว
              </h2>
              <p
                className={`mt-2.5 text-sm ${
                  isBackgroundMode
                    ? 'text-slate-700 dark:text-slate-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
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
                  className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-medium text-slate-700 whitespace-nowrap shrink-0 hover:border-slate-400 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:border-slate-500"
                >
                  เปิดให้ผู้ชนะเดิมลุ้นซ้ำได้
                </button>
              </div>
            </div>
          ) : phase === 'IDLE' ? (
            /* Case 3: Ready to Draw */
            <div className="flex w-full max-w-3xl flex-col items-center text-center">
              <p
                className={`text-xs font-medium tracking-wider tabular-nums ${
                  isBackgroundMode
                    ? 'text-slate-700 dark:text-slate-200'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                พร้อมจับฉลากรอบที่ {nextDrawNumber} · สุ่ม {effectiveDrawCount} รางวัล
              </p>
              <h2
                className={`mt-3 font-display text-4xl font-bold tracking-tight text-slate-900 text-balance sm:text-5xl lg:text-6xl dark:text-white ${
                  isBackgroundMode ? 'drop-shadow-xs' : ''
                }`}
              >
                {activePrize ? activePrize.name : 'ใครจะเป็นผู้โชคดี?'}
              </h2>
              {activePrize?.description && (
                <p
                  className={`mt-3 text-base ${
                    isBackgroundMode
                      ? 'text-slate-700 dark:text-slate-200'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {activePrize.description}
                </p>
              )}

              {/* Ready Preview Strip */}
              <div
                className={`mt-8 w-full max-w-2xl rounded-2xl border px-6 py-6 ${
                  isBackgroundMode
                    ? 'border-slate-200/80 bg-white/85 shadow-lg backdrop-blur-md dark:border-slate-700/70 dark:bg-[#0B0F17]/82'
                    : 'border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-[#0B0F17]/90'
                }`}
              >
                {/* Stop Mode & Duration Settings */}
                <div className="flex flex-wrap items-center justify-center gap-4 border-b border-slate-200 pb-5 dark:border-slate-800/80">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">วิธีหยุดสุ่ม</span>
                    <div className="inline-flex rounded-lg border border-slate-200 bg-slate-200/70 p-0.5 dark:border-slate-800 dark:bg-[#131924]">
                      <button
                        type="button"
                        onClick={() => onChangeStopMode('auto')}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                          stopMode === 'auto'
                            ? 'bg-amber-500 text-slate-950'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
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
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        กดอีกครั้งเพื่อหยุด
                      </button>
                    </div>
                  </div>

                  {stopMode === 'auto' ? (
                    <div className="flex items-center gap-2">
                      <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0 dark:text-amber-400" />
                      <label
                        htmlFor="draw-duration-input"
                        className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400"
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
                        className="w-16 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-center font-mono text-xs font-semibold text-slate-900 tabular-nums focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-[#131924] dark:text-white dark:focus:border-amber-400"
                      />
                      <span className="text-xs text-slate-500 whitespace-nowrap dark:text-slate-400">วินาที</span>
                      <div className="hidden items-center gap-1 sm:inline-flex">
                        {[2, 3.5, 5, 10].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() => onChangeDrawDurationSec(sec)}
                            className={`rounded-md border px-2 py-1 font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                              drawDurationSec === sec
                                ? 'border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-slate-200 bg-white text-slate-500 hover:text-slate-900 dark:border-slate-800 dark:bg-[#131924] dark:text-slate-400 dark:hover:text-white'
                            }`}
                          >
                            {sec}s
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      หมุนต่อเนื่องจนกว่าจะกดปุ่มหยุด, Spacebar หรือตัว Pointer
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
                      ? 'กด Spacebar หรือตัว Pointer เพื่อเริ่มสุ่ม และกดอีกครั้งเพื่อหยุดรับผล'
                      : 'หรือกด Spacebar / ตัว Pointer (PageDown, ArrowRight, Enter) เพื่อเริ่มจับฉลาก'}
                  </p>
                </div>
              </div>
            </div>
          ) : phase === 'DRAWING' ? (
            /* Case 4: Active Exciting Animation */
            <>
              <div
                className={
                  animationMode === 'spotlight'
                    ? 'min-h-0 w-full flex-1 overflow-hidden px-1 pt-1'
                    : 'min-h-0 w-full flex-1 overflow-y-auto px-2 py-2'
                }
              >
                <div
                  className={
                    animationMode === 'spotlight'
                      ? 'flex h-full min-h-0 w-full flex-col'
                      : 'flex min-h-full w-full flex-col items-center justify-center'
                  }
                >
              {animationMode === 'slot' && (
                <div
                  className={
                    slotStrips.length > 5
                      ? `mx-auto grid w-full grid-cols-2 sm:grid-cols-5 ${
                          isFullscreen ? 'max-w-[95vw] 2xl:max-w-[1720px] gap-4' : 'max-w-6xl gap-3'
                        }`
                      : `mx-auto flex w-full flex-wrap items-center justify-center ${
                          isFullscreen ? 'max-w-[92vw] xl:max-w-[1200px] gap-6' : 'max-w-[980px] gap-5'
                        }`
                  }
                >
                  {slotStrips.map((strip, reelIdx) => {
                    const offset = slotOffsets[reelIdx] || 0;
                    const isLocked = slotLocked[reelIdx];
                    const visibleWindowHeight = slotRowHeight * 3;
                    const centerPad = slotRowHeight;
                    const singleReel = slotStrips.length === 1;
                    const compactMany = slotStrips.length > 5;

                    return (
                      <div
                        key={reelIdx}
                        className={`relative overflow-hidden rounded-2xl border bg-slate-50 transition-colors duration-200 dark:bg-[#0B0F17] ${
                          isLocked
                            ? 'border-amber-500 shadow-lg shadow-amber-500/20 dark:border-amber-400'
                            : 'border-slate-300 dark:border-slate-700'
                        } ${
                          singleReel
                            ? isFullscreen
                              ? 'w-full max-w-4xl'
                              : 'w-full max-w-2xl'
                            : compactMany
                              ? 'w-full'
                              : isFullscreen
                                ? 'w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1.1rem)]'
                                : 'w-full sm:w-[calc(50%-0.65rem)] lg:w-[calc(33.333%-0.9rem)]'
                        }`}
                        style={{ height: `${visibleWindowHeight}px` }}
                      >
                        {/* Center Golden Target Window */}
                        <div
                          className="pointer-events-none absolute inset-x-0 z-20 border-y border-amber-500/70 bg-amber-500/10 dark:border-amber-400/70"
                          style={{
                            top: `${centerPad}px`,
                            height: `${slotRowHeight}px`,
                          }}
                        />
                        {/* Top & Bottom Fade Gradients */}
                        <div
                          className={`pointer-events-none absolute inset-x-0 top-0 z-10 bg-gradient-to-b from-slate-50 to-transparent dark:from-[#0B0F17] ${
                            compactMany ? 'h-11' : 'h-16'
                          }`}
                          aria-hidden="true"
                        />
                        <div
                          className={`pointer-events-none absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-slate-50 to-transparent dark:from-[#0B0F17] ${
                            compactMany ? 'h-11' : 'h-16'
                          }`}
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
                            const isTargetRow =
                              rowIdx === (slotTargetIndices[reelIdx] ?? strip.length - 1);
                            return (
                              <div
                                key={`${person.id}-${rowIdx}`}
                                className={`flex flex-col items-center justify-center text-center ${
                                  compactMany ? 'px-2.5' : 'px-4'
                                }`}
                                style={{ height: `${slotRowHeight}px` }}
                              >
                                <span
                                  className={`truncate leading-tight font-display font-bold max-w-full ${
                                    singleReel
                                      ? isFullscreen
                                        ? 'text-3xl sm:text-5xl'
                                        : 'text-2xl sm:text-4xl'
                                      : compactMany
                                        ? isFullscreen
                                          ? 'text-lg xl:text-xl'
                                          : 'text-sm sm:text-base'
                                        : isFullscreen
                                          ? 'text-2xl sm:text-3xl'
                                          : 'text-xl sm:text-2xl'
                                  } ${
                                    isLocked && isTargetRow
                                      ? 'text-amber-600 dark:text-amber-300'
                                      : 'text-slate-900 dark:text-slate-100'
                                  }`}
                                >
                                  {person.name}
                                </span>
                                {person.detail && (!compactMany || isFullscreen) && (
                                  <span
                                    className={`mt-0.5 truncate leading-tight text-slate-600 max-w-full dark:text-slate-300 ${
                                      isFullscreen && !compactMany ? 'text-sm' : 'text-xs'
                                    }`}
                                  >
                                    {person.detail}
                                  </span>
                                )}
                                {person.detail2 && (!compactMany || isFullscreen) && (
                                  <span
                                    className={`truncate leading-tight text-slate-400 max-w-full dark:text-slate-500 ${
                                      isFullscreen && !compactMany ? 'text-xs' : 'text-[11px]'
                                    }`}
                                  >
                                    {person.detail2}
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
                  const total = Math.max(1, spotlightGrid.length);
                  const boxW = Math.max(260, spotlightBoxSize.width - 8);
                  const boxH = Math.max(180, spotlightBoxSize.height - 8);
                  const containerAspect = boxW / boxH;
                  const targetTileAspect = total > 80 ? 2.6 : 2.3;
                  const maxColsByWidth = Math.max(1, Math.floor(boxW / 44));
                  let cols = Math.round(Math.sqrt((total * containerAspect) / targetTileAspect));
                  cols = Math.max(1, Math.min(total, maxColsByWidth, cols));
                  const rows = Math.max(1, Math.ceil(total / cols));

                  const roughCellH = boxH / rows;
                  const gapPx =
                    roughCellH >= 56 ? 8 : roughCellH >= 32 ? 5 : roughCellH >= 20 ? 3 : 2;
                  const cellH = Math.max(12, (boxH - Math.max(0, rows - 1) * gapPx) / rows);
                  const useFullHeight = rows * 92 + Math.max(0, rows - 1) * gapPx > boxH;

                  const fontPx =
                    cellH >= 56
                      ? 15
                      : cellH >= 38
                        ? 13
                        : cellH >= 26
                          ? 11.5
                          : cellH >= 19
                            ? 10.5
                            : Math.max(8, Math.floor(cellH * 0.56));

                  const radiusClass =
                    cellH >= 48
                      ? 'rounded-xl'
                      : cellH >= 26
                        ? 'rounded-lg'
                        : cellH >= 18
                          ? 'rounded-md'
                          : 'rounded-[3px]';

                  const padClass = cellH >= 36 ? 'px-2' : cellH >= 20 ? 'px-1' : 'px-0.5';

                  return (
                    <div className="flex h-full min-h-0 w-full flex-col">
                      <p
                        className={`mb-1.5 shrink-0 text-center text-xs font-medium tabular-nums ${
                          isBackgroundMode
                            ? 'text-slate-700 dark:text-slate-200'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        สปอตไลท์กริด · แสดงรายชื่อผู้มีสิทธิ์ทั้งหมด {spotlightGrid.length.toLocaleString()} คน
                      </p>
                      <div ref={spotlightBoxRef} className="min-h-0 w-full flex-1 p-1">
                        <div
                          className="grid h-full w-full"
                          style={{
                            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
                            gridTemplateRows: useFullHeight
                              ? `repeat(${rows}, minmax(0, 1fr))`
                              : `repeat(${rows}, minmax(54px, 92px))`,
                            alignContent: useFullHeight ? 'stretch' : 'center',
                            gap: `${gapPx}px`,
                          }}
                        >
                          {spotlightGrid.map((person, idx) => {
                            const isActive = spotlightActiveIdx === idx;
                            const isWinner = spotlightWinnerIndices.includes(idx);
                            const trailRank = spotlightTrailIdx.indexOf(idx);
                            const isTrailing = trailRank > 0;

                            return (
                              <div
                                key={`${person.id}-${idx}`}
                                title={[person.name, person.detail, person.detail2].filter(Boolean).join(' / ')}
                                className={`flex min-w-0 min-h-0 items-center justify-center overflow-hidden border text-center transition-transform duration-100 ${radiusClass} ${padClass} ${
                                  isWinner
                                    ? 'relative z-10 scale-105 border-amber-500 bg-amber-100 text-amber-900 shadow-lg shadow-amber-500/25 dark:border-amber-400 dark:bg-amber-500/20 dark:text-amber-200'
                                    : isActive
                                      ? 'relative z-10 scale-[1.03] border-amber-500 bg-amber-500 text-slate-950 shadow-md shadow-amber-500/30 dark:border-amber-400'
                                      : isTrailing
                                        ? 'border-amber-400/60 bg-amber-50 text-slate-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-slate-100'
                                        : isBackgroundMode
                                          ? 'border-slate-200/80 bg-white/82 text-slate-800 backdrop-blur-[2px] dark:border-slate-700/80 dark:bg-[#0B0F17]/80 dark:text-slate-200'
                                          : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-[#0B0F17] dark:text-slate-300'
                                }`}
                              >
                                <span
                                  className="max-w-full truncate font-display font-semibold leading-none"
                                  style={{ fontSize: `${fontPx}px` }}
                                >
                                  {person.name}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })()}

              {animationMode === 'cards' && (
                <div
                  className={
                    cardDisplayNames.length > 5
                      ? `mx-auto grid w-full grid-cols-2 sm:grid-cols-5 ${
                          isFullscreen ? 'max-w-[95vw] 2xl:max-w-[1720px] gap-4' : 'max-w-6xl gap-3'
                        }`
                      : `mx-auto flex w-full flex-wrap items-center justify-center ${
                          isFullscreen ? 'max-w-[92vw] xl:max-w-[1200px] gap-6' : 'max-w-[980px] gap-5'
                        }`
                  }
                >
                  {cardDisplayNames.map((person, idx) => {
                    const flipped = cardFlipped[idx];
                    const singleCard = cardDisplayNames.length === 1;
                    const compactMany = cardDisplayNames.length > 5;
                    return (
                      <div
                        key={idx}
                        className={`perspective-1000 ${
                          singleCard
                            ? isFullscreen
                              ? 'h-72 w-full max-w-xl'
                              : 'h-60 w-full max-w-md'
                            : compactMany
                              ? isFullscreen
                                ? 'h-44 xl:h-52 w-full'
                                : 'h-36 w-full'
                              : isFullscreen
                                ? 'h-56 w-full sm:w-[calc(50%-0.75rem)] lg:w-[calc(33.333%-1.1rem)]'
                                : 'h-48 w-full sm:w-[calc(50%-0.65rem)] lg:w-[calc(33.333%-0.9rem)]'
                        }`}
                      >
                        <div
                          className={`preserve-3d relative h-full w-full transition-transform duration-500 ${
                            flipped ? 'rotate-y-180' : ''
                          }`}
                        >
                          {/* Front Shuffling Face */}
                          <div
                            className={`backface-hidden absolute inset-0 flex flex-col items-center justify-center rounded-2xl border border-amber-400/60 bg-slate-50 text-center dark:border-amber-500/40 dark:bg-[#0B0F17] ${
                              compactMany ? 'p-3' : 'p-6'
                            }`}
                          >
                            <span className="font-mono text-xs text-amber-600 tabular-nums dark:text-amber-400">
                              กำลังสับ #{idx + 1}
                            </span>
                            <div
                              className={`mt-2 max-w-full truncate font-display font-bold text-slate-900 dark:text-slate-100 ${
                                singleCard
                                  ? isFullscreen
                                    ? 'text-4xl'
                                    : 'text-3xl'
                                  : compactMany
                                    ? isFullscreen
                                      ? 'text-xl xl:text-2xl'
                                      : 'text-base'
                                    : isFullscreen
                                      ? 'text-2xl'
                                      : 'text-xl'
                              }`}
                            >
                              {person?.name}
                            </div>
                          </div>

                          {/* Back Revealed Face */}
                          <div
                            className={`backface-hidden rotate-y-180 absolute inset-0 flex flex-col items-center justify-center rounded-2xl border-2 border-amber-500 bg-gradient-to-b from-amber-50 to-white text-center shadow-xl shadow-amber-500/20 dark:border-amber-400 dark:from-amber-500/20 dark:to-[#0B0F17] ${
                              compactMany ? (isFullscreen ? 'p-4' : 'p-3') : 'p-6'
                            }`}
                          >
                            <span
                              className={`font-mono font-semibold text-amber-700 dark:text-amber-300 ${
                                isFullscreen ? 'text-sm' : 'text-xs'
                              }`}
                            >
                              ผู้โชคดี #{idx + 1}
                            </span>
                            <div
                              className={`mt-1.5 max-w-full truncate font-display font-bold text-slate-900 dark:text-white ${
                                singleCard
                                  ? isFullscreen
                                    ? 'text-4xl sm:text-5xl'
                                    : 'text-3xl sm:text-4xl'
                                  : compactMany
                                    ? isFullscreen
                                      ? 'text-xl xl:text-3xl'
                                      : 'text-base sm:text-lg'
                                    : isFullscreen
                                      ? 'text-2xl sm:text-3xl'
                                      : 'text-xl sm:text-2xl'
                              }`}
                            >
                              {person?.name}
                            </div>
                            {person?.detail && (
                              <span
                                className={`mt-1 max-w-full text-amber-700/90 dark:text-amber-200/90 ${
                                  isFullscreen
                                    ? compactMany
                                      ? 'line-clamp-1 text-sm xl:text-base'
                                      : 'line-clamp-1 text-base'
                                    : compactMany
                                      ? 'truncate text-xs'
                                      : 'truncate text-sm'
                                }`}
                              >
                                {person.detail}
                              </span>
                            )}
                            {person?.detail2 && (
                              <span
                                className={`mt-0.5 max-w-full text-slate-500 dark:text-slate-400 ${
                                  isFullscreen
                                    ? compactMany
                                      ? 'line-clamp-1 text-xs xl:text-sm'
                                      : 'line-clamp-1 text-sm'
                                    : compactMany
                                      ? 'truncate text-[11px]'
                                      : 'truncate text-xs'
                                }`}
                              >
                                {person.detail2}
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
                      <p
                        className={`mt-2 text-xs ${
                          isBackgroundMode
                            ? 'text-slate-700 dark:text-slate-200'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        หรือกด Spacebar / ตัว Pointer เพื่อหยุดสุ่มและดูผลรางวัล
                      </p>
                    )}
                  </>
                ) : (
                  remainingSec !== null && (
                    <p
                      className={`font-mono text-xs tabular-nums ${
                        isBackgroundMode
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      กำลังสุ่มผู้โชคดี · เหลือ {remainingSec.toFixed(1)} วินาที
                    </p>
                  )
                )}
              </div>
            </>
          ) : (
            /* Case 5: REVEALED Winner Celebration */
            <div
              className={`mx-auto flex w-full flex-col items-center text-center ${
                isFullscreen
                  ? revealedRecords.length > 6
                    ? 'max-w-[95vw] 2xl:max-w-[1720px]'
                    : revealedRecords.length > 1
                      ? 'max-w-[92vw] 2xl:max-w-[1520px]'
                      : 'max-w-5xl'
                  : revealedRecords.length > 6
                    ? 'max-w-6xl'
                    : 'max-w-4xl'
              }`}
            >
              <div
                className={`inline-flex items-center gap-2 font-medium text-amber-600 dark:text-amber-400 ${
                  isFullscreen ? 'text-base sm:text-lg font-semibold' : 'text-sm'
                }`}
              >
                <Sparkles className={isFullscreen ? 'h-5 w-5' : 'h-4 w-4'} />
                ขอแสดงความยินดีกับผู้โชคดี
              </div>

              {revealedRecords.length === 1 ? (
                <div
                  className={`mt-5 w-full rounded-2xl border shadow-2xl shadow-amber-500/15 ${
                    isFullscreen ? 'max-w-4xl px-10 py-12 lg:px-14 lg:py-16' : 'max-w-2xl px-8 py-10'
                  } ${
                    isBackgroundMode
                      ? 'border-amber-400/80 bg-white/90 backdrop-blur-md dark:border-amber-400/70 dark:bg-[#0B0F17]/88'
                      : 'border-amber-400/70 bg-amber-50/40 dark:border-amber-400/60 dark:bg-[#0B0F17]'
                  }`}
                >
                  <div
                    className={`font-mono text-slate-500 tabular-nums dark:text-slate-400 ${
                      isFullscreen ? 'text-sm sm:text-base' : 'text-xs'
                    }`}
                  >
                    ผู้โชคดีลำดับที่ #{revealedRecords[0].drawNumber} · {revealedRecords[0].prizeName}
                  </div>
                  <h2
                    className={`mt-3 font-display font-bold tracking-tight text-amber-600 text-balance dark:text-amber-300 ${
                      isFullscreen
                        ? 'text-5xl sm:text-7xl lg:text-8xl'
                        : 'text-4xl sm:text-5xl lg:text-6xl'
                    }`}
                  >
                    {revealedRecords[0].participantName}
                  </h2>
                  {revealedRecords[0].participantDetail && (
                    <p
                      className={`mt-4 font-medium text-slate-700 dark:text-slate-200 ${
                        isFullscreen ? 'text-xl sm:text-2xl lg:text-3xl' : 'text-lg'
                      }`}
                    >
                      {revealedRecords[0].participantDetail}
                    </p>
                  )}
                  {revealedRecords[0].participantDetail2 && (
                    <p
                      className={`mt-1.5 text-slate-500 dark:text-slate-400 ${
                        isFullscreen ? 'text-lg sm:text-xl lg:text-2xl' : 'text-sm sm:text-base'
                      }`}
                    >
                      {revealedRecords[0].participantDetail2}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  className={`flex w-full flex-wrap justify-center ${
                    revealedRecords.length > 6
                      ? isFullscreen
                        ? 'mt-6 gap-4 lg:gap-5'
                        : 'mt-4 gap-2.5'
                      : isFullscreen
                        ? 'mt-7 gap-5'
                        : 'mt-6 gap-4'
                  }`}
                >
                  {revealedRecords.map((rec) => {
                    const forfeited = rec.status === 'forfeited';
                    const compactMany = revealedRecords.length > 6;
                    return (
                      <div
                        key={rec.id}
                        className={`flex flex-col items-center justify-between rounded-xl border text-center transition-colors ${
                          compactMany
                            ? isFullscreen
                              ? 'w-[calc(50%-0.5rem)] sm:w-[calc(33.333%-0.7rem)] lg:w-[calc(20%-1rem)] p-4 xl:p-6'
                              : 'w-[calc(50%-0.35rem)] sm:w-[calc(33.333%-0.45rem)] lg:w-[calc(20%-0.5rem)] p-3'
                            : isFullscreen
                              ? 'w-full sm:w-[calc(50%-0.625rem)] lg:w-[calc(33.333%-0.85rem)] p-6 lg:p-7'
                              : 'w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(33.333%-0.67rem)] p-5'
                        } ${
                          forfeited
                            ? 'border-slate-200 bg-slate-100/70 opacity-55 dark:border-slate-800 dark:bg-[#0B0F17]/50'
                            : isBackgroundMode
                              ? 'border-amber-400/70 bg-white/90 shadow-lg shadow-amber-500/10 backdrop-blur-md dark:border-amber-400/60 dark:bg-[#0B0F17]/88'
                              : 'border-amber-400/60 bg-amber-50/40 shadow-lg shadow-amber-500/10 dark:border-amber-400/50 dark:bg-[#0B0F17]'
                        }`}
                      >
                        <div className="w-full min-w-0">
                          <div
                            className={`flex flex-wrap items-center justify-center gap-2 text-slate-500 tabular-nums dark:text-slate-400 ${
                              isFullscreen ? 'text-xs xl:text-sm' : 'text-xs'
                            }`}
                          >
                            <span>ลำดับที่ #{rec.drawNumber}</span>
                            {forfeited && <span className="text-rose-500 dark:text-rose-400">สละสิทธิ์</span>}
                          </div>
                          <h3
                            className={`font-display font-bold text-amber-600 dark:text-amber-300 ${
                              compactMany
                                ? isFullscreen
                                  ? 'mt-1.5 truncate text-2xl sm:text-3xl xl:text-4xl'
                                  : 'mt-1 truncate text-base'
                                : isFullscreen
                                  ? 'mt-2.5 text-3xl sm:text-4xl xl:text-5xl leading-tight'
                                  : 'mt-2 truncate text-xl'
                            }`}
                          >
                            {rec.participantName}
                          </h3>
                          {rec.participantDetail && (
                            <p
                              className={`text-slate-700 dark:text-slate-200 ${
                                compactMany
                                  ? isFullscreen
                                    ? 'mt-1.5 line-clamp-1 text-sm sm:text-base xl:text-lg leading-snug'
                                    : 'mt-0.5 truncate text-xs'
                                  : isFullscreen
                                    ? 'mt-2 line-clamp-2 text-base sm:text-lg xl:text-xl leading-snug'
                                    : 'mt-1 truncate text-sm'
                              }`}
                            >
                              {rec.participantDetail}
                            </p>
                          )}
                          {rec.participantDetail2 && (
                            <p
                              className={`text-slate-500 dark:text-slate-400 ${
                                compactMany
                                  ? isFullscreen
                                    ? 'mt-0.5 line-clamp-1 text-xs sm:text-sm xl:text-base leading-snug'
                                    : 'mt-0.5 truncate text-[11px]'
                                  : isFullscreen
                                    ? 'mt-1 line-clamp-1 text-sm sm:text-base xl:text-lg leading-snug'
                                    : 'mt-0.5 truncate text-xs'
                              }`}
                            >
                              {rec.participantDetail2}
                            </p>
                          )}
                        </div>
                        {!forfeited && (
                          <button
                            type="button"
                            onClick={() => handleForfeitAndRedraw(rec.id)}
                            className={`self-center font-medium text-slate-500 underline-offset-4 hover:text-rose-600 hover:underline dark:text-slate-400 dark:hover:text-rose-300 ${
                              compactMany
                                ? isFullscreen
                                  ? 'mt-3 text-xs'
                                  : 'mt-2 text-[11px]'
                                : isFullscreen
                                  ? 'mt-5 text-xs sm:text-sm'
                                  : 'mt-4 text-xs'
                            }`}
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
              <div
                className={`flex flex-wrap items-center justify-center gap-3 ${
                  isFullscreen
                    ? 'mt-7'
                    : revealedRecords.length > 6
                      ? 'mt-5'
                      : 'mt-8'
                }`}
              >
                <button
                  type="button"
                  onClick={handleResetToIdle}
                  className={`inline-flex items-center gap-2 rounded-xl bg-amber-500 font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400 ${
                    isFullscreen ? 'px-7 py-3.5 text-base' : 'px-6 py-3 text-sm'
                  }`}
                >
                  จับรางวัลรอบถัดไป
                </button>
                {eligibleParticipants.length > 0 && (
                  <button
                    type="button"
                    onClick={() => handleForfeitAndRedraw()}
                    className={`inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white font-medium text-slate-700 whitespace-nowrap shrink-0 transition-colors hover:border-rose-500/60 hover:text-rose-600 dark:border-slate-700 dark:bg-[#0B0F17] dark:text-slate-200 dark:hover:text-rose-200 ${
                      isFullscreen ? 'px-6 py-3.5 text-base' : 'px-5 py-3 text-sm'
                    }`}
                  >
                    <RotateCcw className="h-4 w-4" />
                    สละสิทธิ์ &amp; สุ่มใหม่ทันที
                  </button>
                )}
              </div>
              <p
                className={`mt-3 text-xs ${
                  isBackgroundMode
                    ? 'text-slate-700 dark:text-slate-300'
                    : 'text-slate-500'
                }`}
              >
                กด Spacebar หรือตัว Pointer เพื่อเตรียมสุ่มรอบถัดไป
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
