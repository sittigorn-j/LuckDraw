export interface Participant {
  id: string;
  name: string;
  detail?: string;
  detail2?: string;
  wonCount: number;
  isForfeited?: boolean;
  addedAt: number;
}

export interface Prize {
  id: string;
  name: string;
  totalQuantity: number;
  remainingQuantity: number;
  description?: string;
}

export interface WinnerRecord {
  id: string;
  drawNumber: number;
  participantId: string;
  participantName: string;
  participantDetail?: string;
  participantDetail2?: string;
  prizeId: string | null;
  prizeName: string;
  drawnAt: number;
  status: 'confirmed' | 'forfeited';
}

export type DrawAnimationMode = 'slot' | 'spotlight' | 'wheel';

export type WheelSliceSize = 'large' | 'medium' | 'small';

export type StopMode = 'auto' | 'manual';

export type ThemeMode = 'light' | 'dark';

export type AppTab = 'stage' | 'participants' | 'prizes' | 'winners';

export interface ParsedSheetData {
  fileName: string;
  sheetNames: string[];
  activeSheet: string;
  rawRows: string[][];
}

export type BannerDisplayMode = 'banner' | 'background';

export interface EventBanner {
  id: string;
  name: string;
  imageDataUrl: string;
  fitMode: 'cover' | 'contain';
  displayMode?: BannerDisplayMode;
  bgOpacity?: number;
  addedAt: number;
}

export interface RaffleSettings {
  excludeWinners: boolean;
  soundEnabled: boolean;
  animationMode: DrawAnimationMode;
  wheelSliceSize?: WheelSliceSize;
  drawCount: number;
  drawDurationSec: number;
  stopMode: StopMode;
  activeBannerId: string | null;
  theme?: ThemeMode;
}

export type StagePhase = 'IDLE' | 'DRAWING' | 'REVEALED';

export type RemoteCommandType =
  | 'START_DRAW'
  | 'STOP_DRAW'
  | 'NEXT_ROUND'
  | 'REDRAW_FORFEIT';

export interface RemoteWinnerSummary {
  id: string;
  drawNumber: number;
  participantName: string;
  participantDetail?: string;
  participantDetail2?: string;
  prizeName: string;
  status: 'confirmed' | 'forfeited';
}

export interface RemoteStageState {
  phase: StagePhase;
  prizeName: string;
  remainingPrizeQty: number | null;
  drawCount: number;
  effectiveDrawCount: number;
  eligibleCount: number;
  totalCount: number;
  animationMode: DrawAnimationMode;
  stopMode: StopMode;
  isStopping: boolean;
  nextDrawNumber: number;
  winners: RemoteWinnerSummary[];
  updatedAt: number;
}
