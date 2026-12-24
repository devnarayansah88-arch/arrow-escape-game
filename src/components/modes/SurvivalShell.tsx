import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Coins,
  Flame,
  Heart,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { gameAudio } from '../../game/audio';
import { HINT_COST } from '../../game/economy';
import { loadLevel } from '../../game/levelLoader';
import { awardSurvivalRunCoins, consumeHintForMode } from '../../game/modes/modeRewards';
import { ensureSurvivalData, recordSurvivalRunResult } from '../../game/modes/modeStorage';
import {
  createSurvivalController,
  SurvivalSnapshot,
  validateSurvivalLevelDef,
} from '../../game/modes/survival';
import { ArrowTile, LevelDef, SaveData, ThemePalette } from '../../game/types';
import { getSkinById, getThemeConfettiPalette } from '../../game/themes';
import GameBoard from '../GameBoard';
import {
  SurvivalConfirmModal,
  SurvivalPauseModal,
  SurvivalSummaryModal,
} from './SurvivalModals';

interface SurvivalShellProps {
  theme: ThemePalette;
  save: SaveData;
  platformMuted: boolean;
  adBusy: boolean;
  isPageVisible: boolean;
  onSaveChange: (updater: (prev: SaveData) => SaveData) => void;
  onToast: (msg: string) => void;
  onCoinPop: (delta: number) => void;
  onConfetti: (palette: string[]) => void;
  onToggleAudio: () => void;
  onExitToHub: () => void;
  onExitToMenu: () => void;
  onGameplayActiveChange: (active: boolean) => void;
  onRegisterBackHandler: (handler: (() => boolean) | null) => void;
}

type ConfirmKind = 'none' | 'exit' | 'restart';

function makeSeed(): number {
  return ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1;
}

export const SurvivalShell: React.FC<SurvivalShellProps> = ({
  theme,
  save,
  platformMuted,
  adBusy,
  isPageVisible,
  onSaveChange,
  onToast,
  onCoinPop,
  onConfetti,
  onToggleAudio,
  onExitToHub,
  onExitToMenu,
  onGameplayActiveChange,
  onRegisterBackHandler,
}) => {
  const controllerRef = useRef(createSurvivalController());
  const exitTimersRef = useRef<number[]>([]);
  const blockedTimerRef = useRef<number | null>(null);
  const completedRunRef = useRef<string | null>(null);
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;

  const [snapshot, setSnapshot] = useState<SurvivalSnapshot | null>(null);
  const [activeLevel, setActiveLevel] = useState<LevelDef | null>(null);
  const [boardKey, setBoardKey] = useState<number>(0);
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>('none');
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastCoinsEarned, setLastCoinsEarned] = useState<number>(0);
  const [dailyCapReached, setDailyCapReached] = useState<boolean>(false);
  const [wasNewBest, setWasNewBest] = useState<boolean>(false);

  const activeSkin = useMemo(() => getSkinById(save.activeSkinId), [save.activeSkinId]);
  const svSave = useMemo(() => ensureSurvivalData(save), [save]);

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

  const loadNextEligibleBoard = useCallback(
    async (mode: 'ready' | 'transition', isCancelled?: () => boolean) => {
      setLoadingBoard(true);
      setLoadError(null);
      const ctrl = controllerRef.current;

      for (let attempt = 0; attempt < 20; attempt++) {
        if (isCancelled?.()) return;
        const nextId = ctrl.getCurrentQueueLevelId();
        if (nextId === null) {
          setSnapshot(ctrl.getSnapshot());
          setActiveLevel(null);
          setLoadingBoard(false);
          return;
        }

        try {
          const def = await loadLevel(nextId);
          if (isCancelled?.()) return;
          if (!validateSurvivalLevelDef(def)) {
            ctrl.skipCurrentLevel('validation_failed', Date.now());
            continue;
          }

          if (mode === 'transition') {
            const res = ctrl.completeStageTransition(def, Date.now());
            if (!res.accepted) {
              ctrl.skipCurrentLevel('slot_rejected', Date.now());
              continue;
            }
            setSnapshot(res.snapshot);
          } else {
            const res = ctrl.loadLevelIntoSlot(def);
            if (!res.accepted) {
              ctrl.skipCurrentLevel('slot_rejected', Date.now());
              continue;
            }
            setSnapshot(res.snapshot);
          }

          setActiveLevel(def);
          setExitingIds(new Set());
          setBoardKey((k) => k + 1);
          setLoadingBoard(false);
          return;
        } catch (err) {
          ctrl.skipCurrentLevel(err instanceof Error ? err.message : 'load_error', Date.now());
        }
      }

      if (!isCancelled?.()) {
        setLoadError('Unable to load verified Survival queue.');
        setLoadingBoard(false);
      }
    },
    []
  );

  const finalizeRun = useCallback(
    (finalSnap: SurvivalSnapshot) => {
      if (completedRunRef.current === finalSnap.runId) return;
      completedRunRef.current = finalSnap.runId;

      const prevBest = ensureSurvivalData(saveRef.current).bestScore;
      setWasNewBest(finalSnap.score > prevBest && finalSnap.score > 0);

      const outcome: 'won' | 'lost' = finalSnap.status === 'won' ? 'won' : 'lost';
      if (outcome === 'won') {
        gameAudio.playWin();
        onConfetti(getThemeConfettiPalette(theme));
      } else {
        gameAudio.playLose();
      }

      const withRecord = recordSurvivalRunResult(saveRef.current, {
        score: finalSnap.score,
        levelsCleared: finalSnap.levelsCleared,
        bestStreak: finalSnap.bestStreak,
        arrowsCleared: finalSnap.arrowsCleared,
        durationMs: finalSnap.elapsedMs,
        livesRemaining: finalSnap.lives,
        recoveryEventsUsed: finalSnap.recoveryEventsUsed,
        outcome,
      });

      const reward = awardSurvivalRunCoins(withRecord, {
        levelsCleared: finalSnap.levelsCleared,
        bestStreak: finalSnap.bestStreak,
        outcome,
        runId: finalSnap.runId,
      });

      saveRef.current = reward.nextSave;
      onSaveChange(() => reward.nextSave);
      setLastCoinsEarned(reward.coinsAwarded);
      setDailyCapReached(reward.dailyCapReached);
      if (reward.coinsAwarded > 0) {
        gameAudio.playCoin();
        onCoinPop(reward.coinsAwarded);
      }
    },
    [onSaveChange, onCoinPop, onConfetti, theme]
  );

  useEffect(() => {
    let cancelled = false;
    clearTimers();
    completedRunRef.current = null;
    setConfirmKind('none');
    setLastCoinsEarned(0);
    setDailyCapReached(false);
    setWasNewBest(false);

    const ctrl = controllerRef.current;
    const snap = ctrl.init({ seed: makeSeed() });
    setSnapshot(snap);
    setActiveLevel(null);
    void loadNextEligibleBoard('ready', () => cancelled);

    return () => {
      cancelled = true;
    };
  }, [clearTimers, loadNextEligibleBoard]);

  const isActivePlaying =
    isPageVisible &&
    !adBusy &&
    confirmKind === 'none' &&
    !loadingBoard &&
    snapshot?.status === 'playing';

  useEffect(() => {
    onGameplayActiveChange(isActivePlaying);
  }, [isActivePlaying, onGameplayActiveChange]);

  useEffect(() => () => onGameplayActiveChange(false), [onGameplayActiveChange]);

  const handleStart = useCallback(() => {
    if (!activeLevel) return;
    gameAudio.unlock();
    gameAudio.playUi();
    const res = controllerRef.current.start(Date.now());
    if (res.accepted) setSnapshot(res.snapshot);
  }, [activeLevel]);

  const handlePause = useCallback(() => {
    const ctrl = controllerRef.current;
    if (ctrl.getSnapshot().status !== 'playing') return;
    gameAudio.playUi();
    setSnapshot(ctrl.pause(Date.now()).snapshot);
  }, []);

  const handleResume = useCallback(() => {
    if (adBusy || !isPageVisible) return;
    const ctrl = controllerRef.current;
    if (ctrl.getSnapshot().status !== 'paused') return;
    gameAudio.playUi();
    setSnapshot(ctrl.resume(Date.now()).snapshot);
  }, [adBusy, isPageVisible]);

  const executeRestart = useCallback(() => {
    clearTimers();
    gameAudio.playUi();
    completedRunRef.current = null;
    setConfirmKind('none');
    setLastCoinsEarned(0);
    setDailyCapReached(false);
    setWasNewBest(false);
    setExitingIds(new Set());

    const ctrl = controllerRef.current;
    const snap = ctrl.init({ seed: makeSeed() });
    setSnapshot(snap);
    setActiveLevel(null);
    void loadNextEligibleBoard('ready');
  }, [clearTimers, loadNextEligibleBoard]);

  const handleRequestRestart = useCallback(() => {
    const st = controllerRef.current.getSnapshot();
    const hasProgress = st.levelsCleared > 0 || st.arrowsCleared > 0 || st.mistakes > 0;
    if ((st.status === 'playing' || st.status === 'paused') && hasProgress) {
      if (st.status === 'playing') handlePause();
      setConfirmKind('restart');
      return;
    }
    executeRestart();
  }, [handlePause, executeRestart]);

  const handleRequestExit = useCallback(() => {
    const st = controllerRef.current.getSnapshot();
    if (st.status === 'playing') {
      handlePause();
      setConfirmKind('exit');
      return;
    }
    if (st.status === 'paused') {
      setConfirmKind('exit');
      return;
    }
    onExitToHub();
  }, [handlePause, onExitToHub]);

  const backStateRef = useRef({ confirmKind, status: snapshot?.status ?? 'idle' });
  backStateRef.current = { confirmKind, status: snapshot?.status ?? 'idle' };

  useEffect(() => {
    onRegisterBackHandler(() => {
      const st = backStateRef.current;
      if (st.confirmKind !== 'none') {
        setConfirmKind('none');
        return true;
      }
      if (st.status === 'paused') {
        handleResume();
        return true;
      }
      if (st.status === 'playing') {
        handlePause();
        setConfirmKind('exit');
        return true;
      }
      onExitToHub();
      return true;
    });
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, handlePause, handleResume, onExitToHub]);

  const handleTileTap = useCallback(
    (tile: ArrowTile) => {
      if (adBusy || confirmKind !== 'none' || loadingBoard) return;
      const ctrl = controllerRef.current;
      const res = ctrl.handleAction({ type: 'tap', tileId: tile.id, nowMs: Date.now() });
      const next = res.snapshot;
      setSnapshot(next);
      if (!res.accepted) return;

      if (next.lastOutcome === 'cleared' || next.lastOutcome === 'level_won') {
        gameAudio.playClear(Math.max(1, next.streak));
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
        }, 320);
        exitTimersRef.current.push(t);
      } else if (next.lastOutcome === 'blocked') {
        gameAudio.playBlocked();
        if (blockedTimerRef.current !== null) {
          window.clearTimeout(blockedTimerRef.current);
        }
        blockedTimerRef.current = window.setTimeout(() => {
          controllerRef.current.clearTransientFeedback();
          setSnapshot(controllerRef.current.getSnapshot());
        }, 420);
      }

      if (next.status === 'lost') {
        finalizeRun(next);
        return;
      }

      if (next.lastOutcome === 'level_won') {
        if (next.lastRecoveryAwarded) {
          gameAudio.playCoin();
          onToast(`+${next.lastClearScore} pts · +1 Life Recovered!`);
        } else {
          onToast(`+${next.lastClearScore} pts · ${next.multiplier.toFixed(2).replace(/\.00$/, '')}×`);
        }

        if (next.status === 'won') {
          finalizeRun(next);
        } else if (next.status === 'stage_transition') {
          void loadNextEligibleBoard('transition');
        }
      }
    },
    [adBusy, confirmKind, loadingBoard, finalizeRun, loadNextEligibleBoard, onToast]
  );

  const handleHint = useCallback(() => {
    if (adBusy || confirmKind !== 'none' || !snapshot || snapshot.status !== 'playing') return;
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

    const purchase = consumeHintForMode(currentSave, activeLevel?.id ?? 1);
    if (!purchase.ok) {
      gameAudio.playBlocked();
      onToast(`Need ${HINT_COST} coins for a hint`);
      return;
    }

    saveRef.current = purchase.nextSave;
    onSaveChange(() => purchase.nextSave);
    if (purchase.coinsSpent > 0) onCoinPop(-purchase.coinsSpent);
    gameAudio.playHint();
    setSnapshot(res.snapshot);
  }, [adBusy, confirmKind, snapshot, activeLevel?.id, onSaveChange, onCoinPop, onToast]);

  const mutableTiles = useMemo(
    () => (snapshot ? snapshot.tiles.map((t) => ({ ...t })) : []),
    [snapshot]
  );
  const blockedEffect = snapshot?.blockedEffect ? { ...snapshot.blockedEffect } : null;
  const anyAudioOn = save.settings.sfxEnabled || save.settings.musicEnabled;

  if (loadError) {
    return (
      <div
        className="flex min-h-full w-full flex-col items-center justify-center gap-4 p-6 text-center"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <p className="font-display text-lg font-bold">Could not load Survival Mode</p>
        <p className="max-w-xs text-xs" style={{ color: theme.textSecondary }}>
          {loadError}
        </p>
        <button
          type="button"
          onClick={onExitToHub}
          className="h-11 rounded-xl px-5 text-sm font-bold cursor-pointer"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          Back to Modes
        </button>
      </div>
    );
  }

  if (!snapshot || (!activeLevel && snapshot.status !== 'won' && snapshot.status !== 'lost')) {
    return (
      <div
        className="flex min-h-full w-full items-center justify-center p-6 text-xs font-semibold"
        style={{ backgroundColor: theme.canvasBg, color: theme.textSecondary }}
        aria-busy="true"
      >
        <span className="opacity-70">Preparing Survival Mode...</span>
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
            aria-label="Exit Survival Mode"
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
              Survival Mode
            </span>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              {activeLevel ? `L${activeLevel.id} (${activeLevel.size}×${activeLevel.size}) · ` : ''}
              {svSave.bestScore > 0 ? `Best ${svSave.bestScore.toLocaleString()}` : '3 Lives · Progressive'}
            </p>
          </div>

          <button
            type="button"
            onClick={handlePause}
            aria-label="Pause Survival Mode"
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
            border: `1px solid ${snapshot.lives === 1 ? theme.danger : theme.surfaceBorder}`,
          }}
        >
          <div className="flex items-center gap-1" aria-label={`${snapshot.lives} of ${snapshot.maxLives} lives`}>
            {Array.from({ length: snapshot.maxLives }).map((_, idx) => (
              <Heart
                key={idx}
                className="h-4 w-4 transition-transform duration-150"
                style={{
                  color: idx < snapshot.lives ? theme.danger : theme.surfaceBorder,
                  fill: idx < snapshot.lives ? theme.danger : 'transparent',
                  transform: idx < snapshot.lives ? 'scale(1)' : 'scale(0.85)',
                }}
              />
            ))}
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.score.toLocaleString()}</span> pts
          </div>

          <div
            className="flex items-center gap-1 font-mono-num font-bold"
            style={{ color: snapshot.streak >= 2 ? theme.gold : theme.textSecondary }}
          >
            <Flame className="h-3.5 w-3.5" />
            <span>
              {snapshot.streak} ({snapshot.multiplier.toFixed(2).replace(/\.00$/, '')}×)
            </span>
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.levelsCleared}</span>/{snapshot.queueLength}
          </div>
        </div>
      </header>

      {/* Center Classic GameBoard or Intro/Ready Screen */}
      <main
        className={`relative flex flex-1 flex-col items-center justify-center py-2 ${
          activeLevel && activeLevel.size >= 9 ? 'px-1.5 sm:px-3' : 'px-3'
        }`}
      >
        {snapshot.status === 'ready' && activeLevel ? (
          <div
            className="anim-modal flex w-full max-w-xs flex-col items-center rounded-3xl p-6 text-center shadow-lg"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <div
              className="flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${theme.danger}22`, color: theme.danger }}
            >
              <Heart className="h-6 w-6 fill-current" />
            </div>
            <h2 className="font-display mt-3 text-2xl font-extrabold">Survival Mode</h2>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
              Start with 3 lives and climb through all 150 verified puzzles. Blocked taps cost 1 life and reset your streak. Every 5 consecutive clears recover +1 life (max 2 per run).
            </p>
            <div className="mt-3 font-mono-num text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Best: <span style={{ color: theme.textPrimary }}>{svSave.bestScore.toLocaleString()} pts</span>
              {' · '}Streak: {svSave.bestStreak}×
            </div>
            <button
              type="button"
              onClick={handleStart}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer transition-transform active:scale-[0.98]"
              style={{ backgroundColor: theme.accent, color: theme.accentText }}
            >
              <Play className="h-4 w-4 fill-current" />
              Start Survival
            </button>
          </div>
        ) : activeLevel ? (
          <GameBoard
            size={activeLevel.size}
            tiles={mutableTiles}
            theme={theme}
            exitingIds={exitingIds}
            blockedEffect={blockedEffect}
            hintTileId={snapshot.hintTileId}
            showBlockGuide={save.settings.showBlockGuide}
            onTileTap={handleTileTap}
            levelKey={`sv-${snapshot.runId}-${boardKey}`}
            skinId={save.activeSkinId ?? 'classic'}
            skinGlowColor={activeSkin.glowColor}
          />
        ) : null}

        {loadingBoard && snapshot.status === 'stage_transition' && (
          <div
            className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center text-xs font-semibold"
            style={{ color: theme.textSecondary }}
            aria-busy="true"
          >
            Loading next puzzle...
          </div>
        )}
      </main>

      {/* Footer Dock (No Undo, No Countdown Timer) */}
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
            disabled={snapshot.status === 'ready'}
            onClick={handleRequestRestart}
            className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 disabled:opacity-40 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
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

      {snapshot.status === 'paused' && confirmKind === 'none' && (
        <SurvivalPauseModal
          theme={theme}
          lives={snapshot.lives}
          score={snapshot.score}
          levelsCleared={snapshot.levelsCleared}
          onResume={handleResume}
          onRestart={handleRequestRestart}
          onHub={onExitToHub}
          onHome={onExitToMenu}
        />
      )}

      {confirmKind === 'exit' && (
        <SurvivalConfirmModal
          theme={theme}
          title="Leave Survival Mode?"
          body="Your current streak, lives, and run score will be discarded."
          cancelLabel="Keep Playing"
          confirmLabel="Exit Run"
          destructive
          onCancel={() => {
            setConfirmKind('none');
            if (controllerRef.current.getSnapshot().status === 'paused') handleResume();
          }}
          onConfirm={() => {
            setConfirmKind('none');
            onExitToHub();
          }}
        />
      )}

      {confirmKind === 'restart' && (
        <SurvivalConfirmModal
          theme={theme}
          title="Restart Survival?"
          body="This resets your lives to 3, clears your streak, and starts a new queue."
          cancelLabel="Keep Playing"
          confirmLabel="Restart Run"
          onCancel={() => {
            setConfirmKind('none');
            if (controllerRef.current.getSnapshot().status === 'paused') handleResume();
          }}
          onConfirm={executeRestart}
        />
      )}

      {(snapshot.status === 'won' || snapshot.status === 'lost') && (
        <SurvivalSummaryModal
          theme={theme}
          outcome={snapshot.status}
          score={snapshot.score}
          bestScore={Math.max(svSave.bestScore, snapshot.score)}
          isNewBest={wasNewBest}
          levelsCleared={snapshot.levelsCleared}
          bestStreak={snapshot.bestStreak}
          arrowsCleared={snapshot.arrowsCleared}
          recoveryEventsUsed={snapshot.recoveryEventsUsed}
          coinsEarned={lastCoinsEarned}
          dailyCapReached={dailyCapReached}
          onReplay={executeRestart}
          onHub={onExitToHub}
        />
      )}
    </div>
  );
};

export default SurvivalShell;
