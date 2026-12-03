/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Moon, Sun, Upload } from 'lucide-react';
import type {
  AppTab,
  DrawAnimationMode,
  EventBanner,
  Participant,
  Prize,
  StopMode,
  ThemeMode,
  WheelSliceSize,
  WinnerRecord,
} from './types/raffle';
import { DEFAULT_PRIZES, createSampleParticipants } from './data/sampleData';
import { DrawStage } from './components/DrawStage';
import { ParticipantsView } from './components/ParticipantsView';
import { PrizesView } from './components/PrizesView';
import { WinnersView } from './components/WinnersView';
import { ImportModal } from './components/ImportModal';
import { RemoteControllerView } from './components/RemoteControllerView';
import { loadOrCreateHostRoomCode, normalizeRoomCode } from './hooks/useRemoteControl';

const STORAGE_KEYS = {
  participants: 'luckydraw_participants_v1',
  prizes: 'luckydraw_prizes_v1',
  winners: 'luckydraw_winners_v1',
  banners: 'luckydraw_banners_v1',
  settings: 'luckydraw_settings_v1',
};

function loadStored<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export default function App() {
  const [remoteRoomParam, setRemoteRoomParam] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    if (!params.has('remote')) return null;
    const raw = params.get('remote') || '';
    return normalizeRoomCode(raw);
  });
  const [activeTab, setActiveTab] = useState<AppTab>('stage');
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const [participants, setParticipants] = useState<Participant[]>(() =>
    loadStored<Participant[]>(STORAGE_KEYS.participants, [])
  );
  const [prizes, setPrizes] = useState<Prize[]>(() =>
    loadStored<Prize[]>(STORAGE_KEYS.prizes, DEFAULT_PRIZES)
  );
  const [winners, setWinners] = useState<WinnerRecord[]>(() =>
    loadStored<WinnerRecord[]>(STORAGE_KEYS.winners, [])
  );
  const [banners, setBanners] = useState<EventBanner[]>(() =>
    loadStored<EventBanner[]>(STORAGE_KEYS.banners, [])
  );

  const initialSettings = loadStored<{
    selectedPrizeId: string | null;
    drawCount: number;
    animationMode: DrawAnimationMode;
    wheelSliceSize?: WheelSliceSize;
    excludeWinners: boolean;
    soundEnabled: boolean;
    drawDurationSec: number;
    stopMode: StopMode;
    activeBannerId: string | null;
    theme?: ThemeMode;
  }>(STORAGE_KEYS.settings, {
    selectedPrizeId: DEFAULT_PRIZES[0]?.id ?? null,
    drawCount: 1,
    animationMode: 'slot',
    wheelSliceSize: 'medium',
    excludeWinners: true,
    soundEnabled: true,
    drawDurationSec: 3.5,
    stopMode: 'auto',
    activeBannerId: null,
    theme: 'dark',
  });

  const [selectedPrizeId, setSelectedPrizeId] = useState<string | null>(
    initialSettings.selectedPrizeId
  );
  const [drawCount, setDrawCount] = useState<number>(initialSettings.drawCount);
  const [animationMode, setAnimationMode] = useState<DrawAnimationMode>(() => {
    const raw = initialSettings.animationMode as string;
    if (raw === 'spotlight') return 'spotlight';
    if (raw === 'wheel' || raw === 'cards') return 'wheel';
    return 'slot';
  });
  const [wheelSliceSize, setWheelSliceSize] = useState<WheelSliceSize>(() => {
    const raw = initialSettings.wheelSliceSize;
    if (raw === 'large' || raw === 'small' || raw === 'medium') return raw;
    return 'medium';
  });
  const [excludeWinners, setExcludeWinners] = useState<boolean>(
    initialSettings.excludeWinners
  );
  const [soundEnabled, setSoundEnabled] = useState<boolean>(
    initialSettings.soundEnabled
  );
  const [drawDurationSec, setDrawDurationSec] = useState<number>(
    initialSettings.drawDurationSec ?? 3.5
  );
  const [stopMode, setStopMode] = useState<StopMode>(
    initialSettings.stopMode ?? 'auto'
  );
  const [activeBannerId, setActiveBannerId] = useState<string | null>(
    initialSettings.activeBannerId ?? null
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(
    initialSettings.theme === 'light' ? 'light' : 'dark'
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', themeMode === 'dark');
  }, [themeMode]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.participants, JSON.stringify(participants));
    } catch {
      // Ignore storage quota errors
    }
  }, [participants]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.prizes, JSON.stringify(prizes));
    } catch {
      // Ignore storage quota errors
    }
  }, [prizes]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.winners, JSON.stringify(winners));
    } catch {
      // Ignore storage quota errors
    }
  }, [winners]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.banners, JSON.stringify(banners));
    } catch {
      // Ignore storage quota errors
    }
  }, [banners]);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEYS.settings,
        JSON.stringify({
          selectedPrizeId,
          drawCount,
          animationMode,
          wheelSliceSize,
          excludeWinners,
          soundEnabled,
          drawDurationSec,
          stopMode,
          activeBannerId,
          theme: themeMode,
        })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [
    selectedPrizeId,
    drawCount,
    animationMode,
    wheelSliceSize,
    excludeWinners,
    soundEnabled,
    drawDurationSec,
    stopMode,
    activeBannerId,
    themeMode,
  ]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        document.documentElement.requestFullscreen?.().catch(() => {});
      } else if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      return next;
    });
  }, []);

  const eligibleParticipants = useMemo(() => {
    return participants.filter((p) => {
      if (p.isForfeited) return false;
      if (excludeWinners && p.wonCount > 0) return false;
      return true;
    });
  }, [participants, excludeWinners]);

  const handleImportParticipants = useCallback(
    (imported: Participant[], mode: 'replace' | 'append') => {
      if (mode === 'replace') {
        setParticipants(imported);
      } else {
        setParticipants((prev) => [...prev, ...imported]);
      }
    },
    []
  );

  const handleLoadSample = useCallback(() => {
    setParticipants(createSampleParticipants());
  }, []);

  const handleAddSingleParticipant = useCallback(
    (name: string, detail?: string, detail2?: string) => {
      const now = Date.now();
      setParticipants((prev) => [
        {
          id: `p-${now}-${Math.random().toString(36).slice(2, 6)}`,
          name,
          detail,
          detail2,
          wonCount: 0,
          addedAt: now,
        },
        ...prev,
      ]);
    },
    []
  );

  const handleRemoveParticipant = useCallback((id: string) => {
    setParticipants((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const handleClearParticipants = useCallback(() => {
    setParticipants([]);
  }, []);

  const handleResetParticipantStatuses = useCallback(() => {
    setParticipants((prev) =>
      prev.map((p) => ({ ...p, wonCount: 0, isForfeited: false }))
    );
  }, []);

  const handleRecordWinners = useCallback(
    (picked: Participant[], prize: Prize | null): WinnerRecord[] => {
      const now = Date.now();
      const startNum = winners.length + 1;
      const newRecords: WinnerRecord[] = picked.map((p, idx) => ({
        id: `win-${now}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
        drawNumber: startNum + idx,
        participantId: p.id,
        participantName: p.name,
        participantDetail: p.detail,
        participantDetail2: p.detail2,
        prizeId: prize ? prize.id : null,
        prizeName: prize ? prize.name : 'รางวัลทั่วไป',
        drawnAt: now + idx,
        status: 'confirmed',
      }));

      setWinners((prev) => [...newRecords.slice().reverse(), ...prev]);

      const pickedIds = new Set(picked.map((p) => p.id));
      setParticipants((prev) =>
        prev.map((p) => (pickedIds.has(p.id) ? { ...p, wonCount: p.wonCount + 1 } : p))
      );

      if (prize) {
        setPrizes((prev) =>
          prev.map((pr) =>
            pr.id === prize.id
              ? {
                  ...pr,
                  remainingQuantity: Math.max(0, pr.remainingQuantity - picked.length),
                }
              : pr
          )
        );
      }

      return newRecords;
    },
    [winners.length]
  );

  const handleForfeitRecord = useCallback(
    (recordId: string) => {
      const target = winners.find((w) => w.id === recordId);
      if (!target || target.status === 'forfeited') return;

      setWinners((prev) =>
        prev.map((w) => (w.id === recordId ? { ...w, status: 'forfeited' } : w))
      );

      setParticipants((prev) =>
        prev.map((p) =>
          p.id === target.participantId ? { ...p, isForfeited: true } : p
        )
      );

      if (target.prizeId) {
        setPrizes((prev) =>
          prev.map((pr) =>
            pr.id === target.prizeId
              ? {
                  ...pr,
                  remainingQuantity: Math.min(pr.totalQuantity, pr.remainingQuantity + 1),
                }
              : pr
          )
        );
      }
    },
    [winners]
  );

  const handleToggleForfeitFromHistory = useCallback(
    (recordId: string) => {
      const target = winners.find((w) => w.id === recordId);
      if (!target) return;
      const nextStatus = target.status === 'confirmed' ? 'forfeited' : 'confirmed';

      setWinners((prev) =>
        prev.map((w) => (w.id === recordId ? { ...w, status: nextStatus } : w))
      );

      setParticipants((prev) =>
        prev.map((p) =>
          p.id === target.participantId
            ? { ...p, isForfeited: nextStatus === 'forfeited' }
            : p
        )
      );

      if (target.prizeId) {
        const delta = nextStatus === 'forfeited' ? 1 : -1;
        setPrizes((prev) =>
          prev.map((pr) =>
            pr.id === target.prizeId
              ? {
                  ...pr,
                  remainingQuantity: Math.max(
                    0,
                    Math.min(pr.totalQuantity, pr.remainingQuantity + delta)
                  ),
                }
              : pr
          )
        );
      }
    },
    [winners]
  );

  const handleClearWinnerHistory = useCallback(() => {
    setWinners([]);
    setParticipants((prev) =>
      prev.map((p) => ({ ...p, wonCount: 0, isForfeited: false }))
    );
    setPrizes((prev) =>
      prev.map((pr) => ({ ...pr, remainingQuantity: pr.totalQuantity }))
    );
  }, []);

  const handleAddPrize = useCallback(
    (name: string, quantity: number, description?: string) => {
      const newPrize: Prize = {
        id: `prize-${Date.now()}`,
        name,
        totalQuantity: quantity,
        remainingQuantity: quantity,
        description,
      };
      setPrizes((prev) => [...prev, newPrize]);
      if (!selectedPrizeId) {
        setSelectedPrizeId(newPrize.id);
      }
    },
    [selectedPrizeId]
  );

  const handleRemovePrize = useCallback(
    (id: string) => {
      setPrizes((prev) => prev.filter((p) => p.id !== id));
      if (selectedPrizeId === id) {
        setSelectedPrizeId(null);
      }
    },
    [selectedPrizeId]
  );

  const handleResetPrizeQuantities = useCallback(() => {
    setPrizes((prev) =>
      prev.map((p) => ({ ...p, remainingQuantity: p.totalQuantity }))
    );
  }, []);

  const handleAddBanner = useCallback((banner: EventBanner) => {
    setBanners((prev) => [banner, ...prev]);
    setActiveBannerId(banner.id);
  }, []);

  const handleUpdateBanner = useCallback((id: string, patch: Partial<EventBanner>) => {
    setBanners((prev) =>
      prev.map((b) => (b.id === id ? { ...b, ...patch } : b))
    );
  }, []);

  const handleDeleteBanner = useCallback(
    (id: string) => {
      setBanners((prev) => {
        const next = prev.filter((b) => b.id !== id);
        if (activeBannerId === id) {
          setActiveBannerId(next[0]?.id ?? null);
        }
        return next;
      });
    },
    [activeBannerId]
  );

  const handleExitRemote = useCallback(() => {
    setRemoteRoomParam(null);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.delete('remote');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const handleEnterRemoteMode = useCallback((prefillCode?: string) => {
    const code = normalizeRoomCode(prefillCode ?? loadOrCreateHostRoomCode());
    setRemoteRoomParam(code);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set('remote', code);
      else url.searchParams.set('remote', '');
      window.history.replaceState({}, '', url.toString());
    }
  }, []);

  const navItems: Array<{ id: AppTab; label: string }> = [
    { id: 'stage', label: 'เวทีจับฉลาก' },
    { id: 'participants', label: `รายชื่อ (${participants.length})` },
    { id: 'prizes', label: `ของรางวัล (${prizes.length})` },
    { id: 'winners', label: `ผลผู้โชคดี (${winners.length})` },
  ];

  if (remoteRoomParam !== null) {
    return (
      <RemoteControllerView
        initialRoomCode={remoteRoomParam}
        themeMode={themeMode}
        onChangeThemeMode={setThemeMode}
        onExitRemote={handleExitRemote}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] text-slate-900 transition-colors duration-150 dark:bg-[#0B0F17] dark:text-slate-100">
      {/* Top Navigation Bar — 3-Zone Contract */}
      {!isFullscreen && (
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-md dark:border-slate-800/90 dark:bg-[#0B0F17]/95">
          <div className="mx-auto flex max-w-[1380px] items-center justify-between gap-4 px-5 py-3.5 lg:gap-8 lg:px-8">
            {/* Zone 1: Brand Wordmark (single text element) */}
            <button
              type="button"
              onClick={() => setActiveTab('stage')}
              className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 transition-colors hover:text-amber-600 dark:text-white dark:hover:text-amber-300"
            >
              จับฉลากผู้โชคดี
            </button>

            {/* Zone 2: Clean single-line text nav links */}
            <nav
              aria-label="เมนูหลัก"
              className="hidden items-center gap-6 md:flex"
            >
              {navItems.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    className={`border-b-2 py-1 text-sm font-medium tabular-nums whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'border-amber-500 text-slate-900 dark:border-amber-400 dark:text-white'
                        : 'border-transparent text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {/* Zone 3: Theme Switcher + Primary Action */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div
                role="group"
                aria-label="เลือกโหมดสีหน้าจอ"
                className="inline-flex items-center rounded-lg border border-slate-200 bg-slate-100 p-0.5 dark:border-slate-800 dark:bg-[#131924]"
              >
                <button
                  type="button"
                  onClick={() => setThemeMode('light')}
                  aria-pressed={themeMode === 'light'}
                  title="โหมดกลางวัน"
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    themeMode === 'light'
                      ? 'bg-white text-amber-600 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Sun className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">กลางวัน</span>
                </button>
                <button
                  type="button"
                  onClick={() => setThemeMode('dark')}
                  aria-pressed={themeMode === 'dark'}
                  title="โหมดกลางคืน"
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    themeMode === 'dark'
                      ? 'bg-slate-800 text-amber-300 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">กลางคืน</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsImportOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 whitespace-nowrap shrink-0 transition-colors hover:bg-amber-400"
              >
                <Upload className="h-4 w-4" />
                <span className="hidden sm:inline">อัปโหลด Excel / CSV</span>
                <span className="sm:hidden">นำเข้าไฟล์</span>
              </button>
            </div>
          </div>

          {/* Mobile Nav Bar */}
          <div className="flex items-center gap-4 overflow-x-auto border-t border-slate-200 px-5 py-2 md:hidden dark:border-slate-800/70">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 text-xs font-medium tabular-nums whitespace-nowrap shrink-0 ${
                    active
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </header>
      )}

      {/* Main Content Container */}
      <main
        className={`mx-auto w-full ${
          isFullscreen
            ? 'max-w-none p-4 lg:p-6'
            : 'max-w-[1380px] px-5 py-6 lg:px-8 lg:py-8'
        }`}
      >
        {activeTab === 'stage' && (
          <div className="space-y-8">
            <DrawStage
              participants={participants}
              eligibleParticipants={eligibleParticipants}
              prizes={prizes}
              selectedPrizeId={selectedPrizeId}
              onSelectPrize={setSelectedPrizeId}
              drawCount={drawCount}
              onChangeDrawCount={setDrawCount}
              animationMode={animationMode}
              onChangeAnimationMode={setAnimationMode}
              wheelSliceSize={wheelSliceSize}
              onChangeWheelSliceSize={setWheelSliceSize}
              drawDurationSec={drawDurationSec}
              onChangeDrawDurationSec={setDrawDurationSec}
              stopMode={stopMode}
              onChangeStopMode={setStopMode}
              excludeWinners={excludeWinners}
              onToggleExcludeWinners={setExcludeWinners}
              soundEnabled={soundEnabled}
              onToggleSound={setSoundEnabled}
              themeMode={themeMode}
              onChangeThemeMode={setThemeMode}
              isFullscreen={isFullscreen}
              onToggleFullscreen={toggleFullscreen}
              nextDrawNumber={winners.length + 1}
              banners={banners}
              activeBannerId={activeBannerId}
              onSelectBanner={setActiveBannerId}
              onAddBanner={handleAddBanner}
              onUpdateBanner={handleUpdateBanner}
              onDeleteBanner={handleDeleteBanner}
              onRecordWinners={handleRecordWinners}
              onForfeitRecord={handleForfeitRecord}
              onOpenImport={() => setIsImportOpen(true)}
              onLoadSample={handleLoadSample}
              onSwitchToRemoteMode={handleEnterRemoteMode}
            />

            {/* Recent Winners Strip below stage (hidden in Fullscreen) */}
            {!isFullscreen && winners.length > 0 && (
              <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-[#131924] dark:shadow-none">
                <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3 dark:border-slate-800">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    ผู้โชคดีล่าสุด
                  </h3>
                  <button
                    type="button"
                    onClick={() => setActiveTab('winners')}
                    className="text-xs font-medium text-amber-600 hover:underline whitespace-nowrap shrink-0 dark:text-amber-400"
                  >
                    ดูทั้งหมดและส่งออกไฟล์ ({winners.length})
                  </button>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {winners.slice(0, 4).map((rec) => (
                    <div
                      key={rec.id}
                      className={`rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-[#0B0F17] ${
                        rec.status === 'forfeited' ? 'opacity-55' : ''
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums dark:text-slate-400">
                        <span>#{rec.drawNumber}</span>
                        <span>{rec.status === 'forfeited' ? 'สละสิทธิ์' : 'รับรางวัล'}</span>
                      </div>
                      <div className="mt-1 truncate font-display text-base font-semibold text-amber-600 dark:text-amber-300">
                        {rec.participantName}
                      </div>
                      {rec.participantDetail && (
                        <div className="mt-0.5 truncate text-xs text-slate-600 dark:text-slate-300">
                          {rec.participantDetail}
                        </div>
                      )}
                      {rec.participantDetail2 && (
                        <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {rec.participantDetail2}
                        </div>
                      )}
                      <div className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                        {rec.prizeName}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === 'participants' && (
          <ParticipantsView
            participants={participants}
            onAddSingle={handleAddSingleParticipant}
            onRemoveParticipant={handleRemoveParticipant}
            onClearAll={handleClearParticipants}
            onResetStatuses={handleResetParticipantStatuses}
            onOpenImport={() => setIsImportOpen(true)}
            onLoadSample={handleLoadSample}
          />
        )}

        {activeTab === 'prizes' && (
          <PrizesView
            prizes={prizes}
            selectedPrizeId={selectedPrizeId}
            onSelectPrizeAndGoStage={(id) => {
              setSelectedPrizeId(id);
              setActiveTab('stage');
            }}
            onAddPrize={handleAddPrize}
            onRemovePrize={handleRemovePrize}
            onResetPrizeQuantities={handleResetPrizeQuantities}
          />
        )}

        {activeTab === 'winners' && (
          <WinnersView
            winners={winners}
            onToggleForfeit={handleToggleForfeitFromHistory}
            onClearHistory={handleClearWinnerHistory}
          />
        )}
      </main>

      {/* Excel / CSV Import Modal */}
      <ImportModal
        isOpen={isImportOpen}
        existingCount={participants.length}
        onClose={() => setIsImportOpen(false)}
        onImport={handleImportParticipants}
      />
    </div>
  );
}
