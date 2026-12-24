import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Footprints,
  Lightbulb,
  Pause,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { gameAudio } from '../../game/audio';
import { HINT_COST } from '../../game/economy';
import { loadLevel } from '../../game/levelLoader';
import {
  createLimitedMovesController,
  LIMITED_MOVES_STAGE_LEVEL_IDS,
  LimitedMovesSnapshot,
} from '../../game/modes/limitedMoves';
import {
  awardLimitedMovesCompletionCoins,
  consumeHintForMode,
} from '../../game/modes/modeRewards';
import { recordLimitedMovesStageResult } from '../../game/modes/modeStorage';
import { ArrowTile, LevelDef, SaveData, ThemePalette } from '../../game/types';
import { getSkinById, getThemeConfettiPalette } from '../../game/themes';
import GameBoard from '../GameBoard';
import {
  ModeExitConfirmModal,
  ModeLostModal,
  ModePauseModal,
  ModeWonModal,
} from './ModeSummaryModal';

interface ModeGameShellProps {
  theme: ThemePalette;
  save: SaveData;
  stageIndex: number;
  platformMuted: boolean;
  adBusy: boolean;
  isPageVisible: boolean;
  onSaveChange: (updater: (prev: SaveData) => SaveData) => void;
  onToast: (msg: string) => void;
  onCoinPop: (delta: number) => void;
  onConfetti: (palette: string[]) => void;
  onToggleAudio: () => void;
  onChangeStage: (nextStageIndex: number) => void;
  onExitToStages: () => void;
  onExitToMenu: () => void;
  onGameplayActiveChange: (active: boolean) => void;
  onRegisterBackHandler: (handler: (() => boolean) | null) => void;
}

export const ModeGameShell: React.FC<ModeGameShellProps> = ({
  theme,
  save,
  stageIndex,
  platformMuted,
  adBusy,
  isPageVisible,
  onSaveChange,
  onToast,
  onCoinPop,
  onConfetti,
  onToggleAudio,
  onChangeStage,
  onExitToStages,
  onExitToMenu,
  onGameplayActiveChange,
  onRegisterBackHandler,
}) => {
  const safeStageIndex = Math.max(
    0,
    Math.min(LIMITED_MOVES_STAGE_LEVEL_IDS.length - 1, stageIndex)
  );
  const targetLevelId = LIMITED_MOVES_STAGE_LEVEL_IDS[safeStageIndex];

  const controllerRef = useRef(createLimitedMovesController());
  const exitTimersRef = useRef<number[]>([]);
  const blockedTimerRef = useRef<number | null>(null);
  const rewardAppliedAttemptRef = useRef<number>(-1);
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;

  const [levelDef, setLevelDef] = useState<LevelDef | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attemptKey, setAttemptKey] = useState<number>(0);
  const [snapshot, setSnapshot] = useState<LimitedMovesSnapshot | null>(null);
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [lastCoinsEarned, setLastCoinsEarned] = useState(0);
  const [dailyCapReached, setDailyCapReached] = useState(false);

  const activeSkin = useMemo(() => getSkinById(save.activeSkinId), [save.activeSkinId]);

  const clearTimers = useCallback(() => {
    for (const id of exitTimersRef.current) {
      window.clearTimeout(id);
    }
    exitTimersRef.current = [];
    if (blockedTimerRef.current !== null) {
      window.clearTimeout(blockedTimerRef.current);
      blockedTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Load verified production level strictly via levelLoader (1–150)
  useEffect(() => {
    let cancelled = false;
    clearTimers();
    setLoadError(null);
    setShowExitConfirm(false);
    setExitingIds(new Set());
    setLastCoinsEarned(0);
    setDailyCapReached(false);

    loadLevel(targetLevelId)
      .then((def) => {
        if (cancelled) return;
        const ctrl = controllerRef.current;
        ctrl.init({
          level: def,
          stageIndex: safeStageIndex,
          totalStages: LIMITED_MOVES_STAGE_LEVEL_IDS.length,
        });
        const started = ctrl.start(Date.now());
        setLevelDef(def);
        setSnapshot(started.snapshot);
        setAttemptKey((k) => k + 1);
      })
      .catch((err) => {
        if (cancelled) return;
        setLoadError(err instanceof Error ? err.message : 'Unable to load stage.');
      });

    return () => {
      cancelled = true;
    };
  }, [targetLevelId, safeStageIndex, clearTimers]);

  // Report exact active gameplay state to App.tsx for CrazyGames lifecycle
  const isActivePlaying =
    isPageVisible &&
    !adBusy &&
    !showExitConfirm &&
    snapshot?.status === 'playing';

  useEffect(() => {
    onGameplayActiveChange(isActivePlaying);
  }, [isActivePlaying, onGameplayActiveChange]);

  useEffect(() => () => onGameplayActiveChange(false), [onGameplayActiveChange]);

  // Pause automatically if visibility lost or ad plays during active play? Wait: keep overlay UX explicit
  // except stop gameplayStart/Stop above and keep timer paused cleanly.

  const handleRestart = useCallback(() => {
    if (!levelDef) return;
    clearTimers();
    gameAudio.playUi();
    const res = controllerRef.current.restart(Date.now());
    setExitingIds(new Set());
    setShowExitConfirm(false);
    setLastCoinsEarned(0);
    setDailyCapReached(false);
    setSnapshot(res.snapshot);
    setAttemptKey((k) => k + 1);
  }, [levelDef, clearTimers]);

  const handlePause = useCallback(() => {
    if (snapshot?.status !== 'playing') return;
    gameAudio.playUi();
    const res = controllerRef.current.pause(Date.now());
    setSnapshot(res.snapshot);
  }, [snapshot?.status]);

  const handleResume = useCallback(() => {
    if (snapshot?.status !== 'paused') return;
    gameAudio.playUi();
    const res = controllerRef.current.resume(Date.now());
    setSnapshot(res.snapshot);
  }, [snapshot?.status]);

  const handleRequestExit = useCallback(() => {
    gameAudio.playUi();
    if (
      snapshot &&
      snapshot.movesUsed > 0 &&
      (snapshot.status === 'playing' || snapshot.status === 'paused')
    ) {
      if (snapshot.status === 'playing') {
        const paused = controllerRef.current.pause(Date.now());
        setSnapshot(paused.snapshot);
      }
      setShowExitConfirm(true);
      return;
    }
    onExitToStages();
  }, [snapshot, onExitToStages]);

  // Register back handler for App.tsx's single Android popstate listener
  const backStateRef = useRef({
    showExitConfirm,
    status: snapshot?.status ?? 'idle',
    movesUsed: snapshot?.movesUsed ?? 0,
  });
  backStateRef.current = {
    showExitConfirm,
    status: snapshot?.status ?? 'idle',
    movesUsed: snapshot?.movesUsed ?? 0,
  };

  useEffect(() => {
    onRegisterBackHandler(() => {
      const st = backStateRef.current;
      if (st.showExitConfirm) {
        setShowExitConfirm(false);
        return true;
      }
      if (st.status === 'paused') {
        const resumed = controllerRef.current.resume(Date.now());
        setSnapshot(resumed.snapshot);
        return true;
      }
      if (st.status === 'playing' && st.movesUsed > 0) {
        const paused = controllerRef.current.pause(Date.now());
        setSnapshot(paused.snapshot);
        setShowExitConfirm(true);
        return true;
      }
      onExitToStages();
      return true;
    });
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, onExitToStages]);

  const handleTileTap = useCallback(
    (tile: ArrowTile) => {
      if (adBusy || showExitConfirm) return;
      const ctrl = controllerRef.current;
      const res = ctrl.handleAction({ type: 'tap', tileId: tile.id, nowMs: Date.now() });
      if (!res.accepted) return;

      const next = res.snapshot;
      setSnapshot(next);

      if (next.extra.lastOutcome === 'cleared') {
        gameAudio.playClear(next.combo);
        setExitingIds((prev) => {
          const copy = new Set(prev);
          copy.add(tile.id);
          return copy;
        });
        const t = window.setTimeout(() => {
          setExitingIds((prev) => {
            if (!prev.has(tile.id)) return prev;
            const copy = new Set(prev);
            copy.delete(tile.id);
            return copy;
          });
        }, 360);
        exitTimersRef.current.push(t);
      } else if (next.extra.lastOutcome === 'blocked') {
        gameAudio.playBlocked();
        if (blockedTimerRef.current !== null) {
          window.clearTimeout(blockedTimerRef.current);
        }
        blockedTimerRef.current = window.setTimeout(() => {
          controllerRef.current.clearTransientFeedback();
          setSnapshot(controllerRef.current.getSnapshot());
        }, 420);
      }

      if (next.status === 'won' && rewardAppliedAttemptRef.current !== attemptKey) {
        rewardAppliedAttemptRef.current = attemptKey;
        gameAudio.playWin();
        onConfetti(getThemeConfettiPalette(theme));

        const withRecord = recordLimitedMovesStageResult(saveRef.current, next.levelId, {
          won: true,
          movesRemaining: next.movesRemaining,
          stars: next.stars,
        });
        const reward = awardLimitedMovesCompletionCoins(withRecord, {
          levelId: next.levelId,
          mistakes: next.mistakes,
        });
        saveRef.current = reward.nextSave;
        onSaveChange(() => reward.nextSave);
        setLastCoinsEarned(reward.coinsAwarded);
        setDailyCapReached(reward.dailyCapReached);
        if (reward.coinsAwarded > 0) {
          gameAudio.playCoin();
          onCoinPop(reward.coinsAwarded);
        }
      } else if (next.status === 'lost' && rewardAppliedAttemptRef.current !== attemptKey) {
        rewardAppliedAttemptRef.current = attemptKey;
        gameAudio.playLose();
        const nextLostSave = recordLimitedMovesStageResult(saveRef.current, next.levelId, {
          won: false,
          movesRemaining: 0,
          stars: 0,
        });
        saveRef.current = nextLostSave;
        onSaveChange(() => nextLostSave);
      }
    },
    [adBusy, showExitConfirm, attemptKey, onSaveChange, onConfetti, onCoinPop, theme]
  );

  const handleHint = useCallback(() => {
    if (adBusy || showExitConfirm || !snapshot || snapshot.status !== 'playing') return;

    // Check balance safely before triggering hint
    const currentSave = saveRef.current;
    if (currentSave.freeHints <= 0 && currentSave.coins < HINT_COST) {
      gameAudio.playBlocked();
      onToast(`Need ${HINT_COST} coins for a hint`);
      return;
    }

    const res = controllerRef.current.handleAction({ type: 'hint', nowMs: Date.now() });
    if (!res.accepted) {
      gameAudio.playBlocked();
      return;
    }

    const purchase = consumeHintForMode(currentSave, snapshot.levelId);
    if (!purchase.ok) {
      gameAudio.playBlocked();
      onToast(`Need ${HINT_COST} coins for a hint`);
      return;
    }

    onSaveChange(() => purchase.nextSave);
    if (purchase.coinsSpent > 0) {
      onCoinPop(-purchase.coinsSpent);
    }
    gameAudio.playHint();
    setSnapshot(res.snapshot);
    onToast(purchase.usedFreeHint ? 'Free hint used · 0 moves spent' : 'Hint used · 0 moves spent');
  }, [adBusy, showExitConfirm, snapshot, onSaveChange, onCoinPop, onToast]);

  const mutableTiles = useMemo(
    () => (snapshot ? snapshot.extra.tiles.map((t) => ({ ...t })) : []),
    [snapshot]
  );

  const blockedEffect = snapshot?.extra.blockedEffect
    ? { ...snapshot.extra.blockedEffect }
    : null;

  const hasNextStage = safeStageIndex < LIMITED_MOVES_STAGE_LEVEL_IDS.length - 1;
  const movesDanger = snapshot ? snapshot.movesRemaining <= 2 : false;
  const anyAudioOn = save.settings.sfxEnabled || save.settings.musicEnabled;

  if (loadError) {
    return (
      <div
        className="flex min-h-full w-full flex-col items-center justify-center gap-4 p-6 text-center"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <p className="font-display text-lg font-bold">Could not load stage</p>
        <p className="max-w-xs text-xs" style={{ color: theme.textSecondary }}>
          {loadError}
        </p>
        <button
          type="button"
          onClick={onExitToStages}
          className="h-11 rounded-xl px-5 text-sm font-bold cursor-pointer"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          Back to Stages
        </button>
      </div>
    );
  }

  if (!levelDef || !snapshot) {
    return (
      <div
        className="flex min-h-full w-full items-center justify-center p-6 text-xs font-semibold"
        style={{ backgroundColor: theme.canvasBg, color: theme.textSecondary }}
        aria-busy="true"
      >
        <span className="opacity-70">Preparing Limited Moves stage...</span>
      </div>
    );
  }

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col justify-between"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      {/* Top HUD */}
      <header className="pt-safe mx-auto w-full max-w-2xl px-4 py-3 [@media(max-height:500px)]:py-1.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleRequestExit}
            aria-label="Back to Limited Moves stages"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <span className="font-display text-lg font-extrabold leading-none">
              Stage {safeStageIndex + 1}/{LIMITED_MOVES_STAGE_LEVEL_IDS.length}
            </span>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              Limited Moves · L{levelDef.id} · {levelDef.tierLabel} · +{snapshot.extra.slack} slack
            </p>
          </div>

          <button
            type="button"
            onClick={handlePause}
            aria-label="Pause stage"
            disabled={snapshot.status !== 'playing'}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95 disabled:opacity-40"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Pause className="h-5 w-5" />
          </button>
        </div>

        {/* Status Strip */}
        <div
          className="mt-3 flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold [@media(max-height:500px)]:mt-1.5 [@media(max-height:500px)]:py-1.5"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${movesDanger ? theme.danger : theme.surfaceBorder}`,
          }}
        >
          <div
            className="flex items-center gap-1.5 font-mono-num font-extrabold"
            style={{ color: movesDanger ? theme.danger : theme.accent }}
            aria-live="polite"
          >
            <Footprints className="h-4 w-4" />
            <span>{snapshot.movesRemaining} moves left</span>
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.remainingArrows}</span> arrows
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            Budget <span style={{ color: theme.textPrimary }}>{snapshot.extra.moveBudget}</span>
          </div>
        </div>
      </header>

      {/* Center Classic GameBoard (unmodified) */}
      <main
        className={`relative flex flex-1 flex-col items-center justify-center py-2 ${
          levelDef.size >= 9 ? 'px-1.5 sm:px-3' : 'px-3'
        }`}
      >
        <GameBoard
          size={levelDef.size}
          tiles={mutableTiles}
          theme={theme}
          exitingIds={exitingIds}
          blockedEffect={blockedEffect}
          hintTileId={snapshot.hintTileId}
          showBlockGuide={save.settings.showBlockGuide}
          onTileTap={handleTileTap}
          levelKey={`lm-${levelDef.id}-${attemptKey}`}
          skinId={save.activeSkinId ?? 'classic'}
          skinGlowColor={activeSkin.glowColor}
        />
      </main>

      {/* Footer Dock (No Undo in Limited Moves) */}
      <footer className="pb-safe mx-auto w-full max-w-md px-4 pt-2 [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-1.5">
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={snapshot.status !== 'playing' || adBusy}
            onClick={handleHint}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${snapshot.hintTileId ? theme.gold : theme.surfaceBorder}`,
            }}
          >
            <Lightbulb
              className="h-5 w-5"
              style={{
                color: save.freeHints > 0 || snapshot.hintTileId ? theme.gold : theme.textPrimary,
              }}
            />
            <span className="font-mono-num">
              {save.freeHints > 0 ? `Hint (${save.freeHints})` : `${HINT_COST}c`}
            </span>
          </button>

          <button
            type="button"
            onClick={handleRestart}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <RotateCcw className="h-5 w-5" />
            <span>Restart</span>
          </button>

          <button
            type="button"
            onClick={onToggleAudio}
            aria-label={platformMuted ? 'Audio muted by platform' : anyAudioOn ? 'Mute audio' : 'Unmute audio'}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            {anyAudioOn && !platformMuted ? (
              <Volume2 className="h-5 w-5" />
            ) : (
              <VolumeX className="h-5 w-5" style={{ color: theme.textSecondary }} />
            )}
            <span>{platformMuted ? 'Muted*' : anyAudioOn ? 'Sound' : 'Muted'}</span>
          </button>

          <div
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label={`${save.coins} coins`}
          >
            <Coins className="h-4 w-4" style={{ color: theme.gold }} />
            <span className="font-mono-num">{save.coins}</span>
          </div>
        </div>
      </footer>

      {snapshot.status === 'paused' && !showExitConfirm && (
        <ModePauseModal
          theme={theme}
          stageNumber={safeStageIndex + 1}
          levelId={levelDef.id}
          movesRemaining={snapshot.movesRemaining}
          onResume={handleResume}
          onRestart={handleRestart}
          onStages={onExitToStages}
          onHome={onExitToMenu}
        />
      )}

      {showExitConfirm && (
        <ModeExitConfirmModal
          theme={theme}
          stageNumber={safeStageIndex + 1}
          onCancel={() => {
            setShowExitConfirm(false);
            if (controllerRef.current.getSnapshot().status === 'paused') {
              const res = controllerRef.current.resume(Date.now());
              setSnapshot(res.snapshot);
            }
          }}
          onConfirmExit={() => {
            setShowExitConfirm(false);
            onExitToStages();
          }}
        />
      )}

      {snapshot.status === 'won' && (
        <ModeWonModal
          theme={theme}
          stageNumber={safeStageIndex + 1}
          levelId={levelDef.id}
          stars={snapshot.stars}
          score={snapshot.score}
          movesUsed={snapshot.movesUsed}
          movesRemaining={snapshot.movesRemaining}
          moveBudget={snapshot.extra.moveBudget}
          coinsEarned={lastCoinsEarned}
          dailyCapReached={dailyCapReached}
          hasNext={hasNextStage}
          onNext={() => onChangeStage(safeStageIndex + 1)}
          onReplay={handleRestart}
          onStages={onExitToStages}
        />
      )}

      {snapshot.status === 'lost' && (
        <ModeLostModal
          theme={theme}
          stageNumber={safeStageIndex + 1}
          levelId={levelDef.id}
          remainingArrows={snapshot.remainingArrows}
          moveBudget={snapshot.extra.moveBudget}
          onRetry={handleRestart}
          onStages={onExitToStages}
        />
      )}
    </div>
  );
};

export default ModeGameShell;
