import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Coins,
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
import { awardTimeAttackRunCoins, consumeHintForMode } from '../../game/modes/modeRewards';
import { ensureTimeAttackData, recordTimeAttackRunResult } from '../../game/modes/modeStorage';
import { TIME_ATTACK_DURATION_MS } from '../../game/modes/scoring';
import {
  createTimeAttackController,
  TimeAttackSnapshot,
  validateTimeAttackLevelDef,
} from '../../game/modes/timeAttack';
import { ArrowTile, LevelDef, SaveData, ThemePalette } from '../../game/types';
import { TimeAttackTier } from '../../game/modes/types';
import { getSkinById, getThemeConfettiPalette } from '../../game/themes';
import GameBoard from '../GameBoard';
import CountdownTimer, { formatCountdownMs } from './CountdownTimer';
import {
  TimeAttackConfirmModal,
  TimeAttackPauseModal,
  TimeAttackSummaryModal,
} from './TimeAttackModals';

interface TimeAttackShellProps {
  theme: ThemePalette;
  save: SaveData;
  tier: TimeAttackTier;
  platformMuted: boolean;
  adBusy: boolean;
  isPageVisible: boolean;
  onSaveChange: (updater: (prev: SaveData) => SaveData) => void;
  onToast: (msg: string) => void;
  onCoinPop: (delta: number) => void;
  onConfetti: (palette: string[]) => void;
  onToggleAudio: () => void;
  onExitToTiers: () => void;
  onExitToMenu: () => void;
  onGameplayActiveChange: (active: boolean) => void;
  onRegisterBackHandler: (handler: (() => boolean) | null) => void;
}

type ConfirmKind = 'none' | 'exit' | 'restart';

function makeSeed(): number {
  return ((Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0) || 1;
}

function tierDisplayName(tier: TimeAttackTier): string {
  return tier === 'easy' ? 'Easy' : tier === 'normal' ? 'Normal' : 'Hard';
}

export const TimeAttackShell: React.FC<TimeAttackShellProps> = ({
  theme,
  save,
  tier,
  platformMuted,
  adBusy,
  isPageVisible,
  onSaveChange,
  onToast,
  onCoinPop,
  onConfetti,
  onToggleAudio,
  onExitToTiers,
  onExitToMenu,
  onGameplayActiveChange,
  onRegisterBackHandler,
}) => {
  const controllerRef = useRef(createTimeAttackController());
  const remainingMsRef = useRef<number>(TIME_ATTACK_DURATION_MS[tier]);
  const exitTimersRef = useRef<number[]>([]);
  const blockedTimerRef = useRef<number | null>(null);
  const completedRunRef = useRef<string | null>(null);
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;

  const [snapshot, setSnapshot] = useState<TimeAttackSnapshot | null>(null);
  const [activeLevel, setActiveLevel] = useState<LevelDef | null>(null);
  const [boardKey, setBoardKey] = useState<number>(0);
  const [timerSyncKey, setTimerSyncKey] = useState<number>(0);
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>('none');
  const [loadingBoard, setLoadingBoard] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [lastCoinsEarned, setLastCoinsEarned] = useState<number>(0);
  const [dailyCapReached, setDailyCapReached] = useState<boolean>(false);
  const [wasNewBest, setWasNewBest] = useState<boolean>(false);

  const activeSkin = useMemo(() => getSkinById(save.activeSkinId), [save.activeSkinId]);
  const taSave = useMemo(() => ensureTimeAttackData(save), [save]);
  const bestForTier = taSave.tiers[tier]?.bestScore ?? 0;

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

  /**
   * Loads and validates the next eligible production level (1–150) safely.
   * Skips invalid/unavailable entries and records diagnostics without consuming countdown time.
   */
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
          if (!validateTimeAttackLevelDef(def)) {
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
            remainingMsRef.current = res.snapshot.remainingTimeMs;
            setTimerSyncKey((k) => k + 1);
          } else {
            const res = ctrl.loadLevelIntoSlot(def);
            if (!res.accepted) {
              ctrl.skipCurrentLevel('slot_rejected', Date.now());
              continue;
            }
            setSnapshot(res.snapshot);
            remainingMsRef.current = res.snapshot.remainingTimeMs;
            setTimerSyncKey((k) => k + 1);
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
        setLoadError('Unable to load verified puzzle queue.');
        setLoadingBoard(false);
      }
    },
    []
  );

  const finalizeRun = useCallback(
    (finalSnap: TimeAttackSnapshot) => {
      if (completedRunRef.current === finalSnap.runId) return;
      completedRunRef.current = finalSnap.runId;

      const prevBest = ensureTimeAttackData(saveRef.current).tiers[finalSnap.tier].bestScore;
      const isNewBest = finalSnap.score > prevBest && finalSnap.score > 0;
      setWasNewBest(isNewBest);

      const outcome: 'won' | 'lost' = finalSnap.status === 'won' ? 'won' : 'lost';
      if (outcome === 'won') {
        gameAudio.playWin();
        onConfetti(getThemeConfettiPalette(theme));
      } else {
        gameAudio.playLose();
      }

      const withRecord = recordTimeAttackRunResult(saveRef.current, {
        tier: finalSnap.tier,
        score: finalSnap.score,
        levelsCleared: finalSnap.levelsCleared,
        arrowsCleared: finalSnap.arrowsCleared,
        remainingTimeMs: finalSnap.remainingTimeMs,
        outcome,
      });

      const reward = awardTimeAttackRunCoins(withRecord, {
        tier: finalSnap.tier,
        levelsCleared: finalSnap.levelsCleared,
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

  // Initialize fresh Time Attack run for selected tier
  useEffect(() => {
    let cancelled = false;
    clearTimers();
    completedRunRef.current = null;
    setConfirmKind('none');
    setLastCoinsEarned(0);
    setDailyCapReached(false);
    setWasNewBest(false);

    const ctrl = controllerRef.current;
    const snap = ctrl.init({ tier, seed: makeSeed() });
    setSnapshot(snap);
    setActiveLevel(null);
    void loadNextEligibleBoard('ready', () => cancelled);

    return () => {
      cancelled = true;
    };
  }, [tier, clearTimers, loadNextEligibleBoard]);

  // Pause controller immediately when page becomes hidden or an ad plays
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

  // Sync authoritative remaining time from CountdownTimer ref whenever visibility/adBusy interrupts play
  useEffect(() => {
    if ((!isPageVisible || adBusy) && controllerRef.current.getSnapshot().status === 'playing') {
      controllerRef.current.syncRemainingTimeMs(remainingMsRef.current);
      const paused = controllerRef.current.pause(Date.now());
      setSnapshot(paused.snapshot);
      remainingMsRef.current = paused.snapshot.remainingTimeMs;
      setTimerSyncKey((k) => k + 1);
    }
  }, [isPageVisible, adBusy]);

  const handleStart = useCallback(() => {
    if (!activeLevel) return;
    gameAudio.unlock();
    gameAudio.playUi();
    const res = controllerRef.current.start(Date.now());
    if (!res.accepted) return;
    setSnapshot(res.snapshot);
    remainingMsRef.current = res.snapshot.remainingTimeMs;
    setTimerSyncKey((k) => k + 1);
  }, [activeLevel]);

  const handlePause = useCallback(() => {
    const ctrl = controllerRef.current;
    if (ctrl.getSnapshot().status !== 'playing') return;
    gameAudio.playUi();
    ctrl.syncRemainingTimeMs(remainingMsRef.current);
    const res = ctrl.pause(Date.now());
    setSnapshot(res.snapshot);
    remainingMsRef.current = res.snapshot.remainingTimeMs;
    setTimerSyncKey((k) => k + 1);
  }, []);

  const handleResume = useCallback(() => {
    if (adBusy || !isPageVisible) return;
    const ctrl = controllerRef.current;
    if (ctrl.getSnapshot().status !== 'paused') return;
    gameAudio.playUi();
    const res = ctrl.resume(Date.now());
    setSnapshot(res.snapshot);
    remainingMsRef.current = res.snapshot.remainingTimeMs;
    setTimerSyncKey((k) => k + 1);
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
    const snap = ctrl.init({ tier, seed: makeSeed() });
    setSnapshot(snap);
    setActiveLevel(null);
    remainingMsRef.current = snap.remainingTimeMs;
    setTimerSyncKey((k) => k + 1);
    void loadNextEligibleBoard('ready');
  }, [tier, clearTimers, loadNextEligibleBoard]);

  const handleRequestRestart = useCallback(() => {
    const st = controllerRef.current.getSnapshot();
    if (st.status === 'playing' && (st.levelsCleared > 0 || st.arrowsCleared > 0)) {
      handlePause();
      setConfirmKind('restart');
      return;
    }
    if (st.status === 'paused' && (st.levelsCleared > 0 || st.arrowsCleared > 0)) {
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
    onExitToTiers();
  }, [handlePause, onExitToTiers]);

  // Register Android Back button handler with App.tsx's single popstate listener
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
      onExitToTiers();
      return true;
    });
    return () => onRegisterBackHandler(null);
  }, [onRegisterBackHandler, handlePause, handleResume, onExitToTiers]);

  const handleExpire = useCallback(() => {
    const ctrl = controllerRef.current;
    const synced = ctrl.syncRemainingTimeMs(0);
    setSnapshot(synced);
    if (synced.status === 'lost') {
      finalizeRun(synced);
    }
  }, [finalizeRun]);

  const handleTileTap = useCallback(
    (tile: ArrowTile) => {
      if (adBusy || confirmKind !== 'none' || loadingBoard) return;
      const ctrl = controllerRef.current;
      // Synchronize authoritative countdown delta before resolving tap
      ctrl.syncRemainingTimeMs(remainingMsRef.current);
      const res = ctrl.handleAction({ type: 'tap', tileId: tile.id, nowMs: Date.now() });
      const next = res.snapshot;
      setSnapshot(next);

      if (next.status === 'lost') {
        finalizeRun(next);
        return;
      }
      if (!res.accepted) return;

      if (next.lastOutcome === 'cleared' || next.lastOutcome === 'level_won') {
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

      if (next.lastOutcome === 'level_won') {
        const bonusSec = Math.round(next.lastClearBonusMs / 1000);
        onToast(`+${next.lastClearScore} pts${bonusSec > 0 ? ` · +${bonusSec}s` : ''}`);
        remainingMsRef.current = next.remainingTimeMs;
        setTimerSyncKey((k) => k + 1);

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

    const ctrl = controllerRef.current;
    ctrl.syncRemainingTimeMs(remainingMsRef.current);
    const res = ctrl.handleAction({ type: 'hint', nowMs: Date.now() });
    setSnapshot(res.snapshot);
    if (res.snapshot.status === 'lost') {
      finalizeRun(res.snapshot);
      return;
    }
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
    if (purchase.coinsSpent > 0) {
      onCoinPop(-purchase.coinsSpent);
    }
    gameAudio.playHint();
  }, [adBusy, confirmKind, snapshot, activeLevel?.id, finalizeRun, onSaveChange, onCoinPop, onToast]);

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
        <p className="font-display text-lg font-bold">Could not load Time Attack</p>
        <p className="max-w-xs text-xs" style={{ color: theme.textSecondary }}>
          {loadError}
        </p>
        <button
          type="button"
          onClick={onExitToTiers}
          className="h-11 rounded-xl px-5 text-sm font-bold cursor-pointer"
          style={{ backgroundColor: theme.accent, color: theme.accentText }}
        >
          Back to Tiers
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
        <span className="opacity-70">Preparing Time Attack...</span>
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
            aria-label="Exit Time Attack"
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
              Time Attack
            </span>
            <p
              className="mt-1 font-mono-num text-[11px] font-medium leading-none"
              style={{ color: theme.textSecondary }}
            >
              {tierDisplayName(tier)}
              {activeLevel ? ` · L${activeLevel.id} (${activeLevel.size}×${activeLevel.size})` : ''}
              {bestForTier > 0 ? ` · Best ${bestForTier.toLocaleString()}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={handlePause}
            aria-label="Pause Time Attack"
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
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <CountdownTimer
            running={isActivePlaying}
            remainingMs={snapshot.remainingTimeMs}
            syncKey={timerSyncKey}
            remainingMsRef={remainingMsRef}
            onExpire={handleExpire}
            textColor={theme.textPrimary}
            dangerColor={theme.danger}
            iconColor={theme.accent}
          />

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.score.toLocaleString()}</span> pts
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.levelsCleared}</span> cleared
          </div>

          <div className="font-mono-num" style={{ color: theme.textSecondary }}>
            <span style={{ color: theme.textPrimary }}>{snapshot.remainingArrows}</span> left
          </div>
        </div>
      </header>

      {/* Center Classic GameBoard or Ready Screen */}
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
              style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
            >
              <Clock className="h-6 w-6" />
            </div>
            <h2 className="font-display mt-3 text-2xl font-extrabold">
              {tierDisplayName(tier)} · {formatCountdownMs(snapshot.baseDurationMs)}
            </h2>
            <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
              Clear verified boards before the clock hits zero. Each clear grants score and a capped time bonus.
            </p>
            <div className="mt-3 font-mono-num text-xs font-semibold" style={{ color: theme.textSecondary }}>
              Best: <span style={{ color: theme.textPrimary }}>{bestForTier.toLocaleString()} pts</span>
              {' · '}Pool: {snapshot.queueLength}
            </div>
            <button
              type="button"
              onClick={handleStart}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer transition-transform active:scale-[0.98]"
              style={{ backgroundColor: theme.accent, color: theme.accentText }}
            >
              <Play className="h-4 w-4 fill-current" />
              Start Countdown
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
            levelKey={`ta-${snapshot.runId}-${boardKey}`}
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
            Loading next board (clock paused)...
          </div>
        )}
      </main>

      {/* Footer Controls */}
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
        <TimeAttackPauseModal
          theme={theme}
          tier={tier}
          remainingMs={snapshot.remainingTimeMs}
          score={snapshot.score}
          onResume={handleResume}
          onRestart={handleRequestRestart}
          onHub={onExitToTiers}
          onHome={onExitToMenu}
        />
      )}

      {confirmKind === 'exit' && (
        <TimeAttackConfirmModal
          theme={theme}
          title="Leave Time Attack?"
          body="Your current run score and progress will be discarded."
          cancelLabel="Keep Playing"
          confirmLabel="Exit Run"
          destructive
          onCancel={() => {
            setConfirmKind('none');
            if (controllerRef.current.getSnapshot().status === 'paused') {
              handleResume();
            }
          }}
          onConfirm={() => {
            setConfirmKind('none');
            onExitToTiers();
          }}
        />
      )}

      {confirmKind === 'restart' && (
        <TimeAttackConfirmModal
          theme={theme}
          title="Restart Run?"
          body="This resets your countdown, score, and queue back to the start."
          cancelLabel="Keep Playing"
          confirmLabel="Restart Run"
          onCancel={() => {
            setConfirmKind('none');
            if (controllerRef.current.getSnapshot().status === 'paused') {
              handleResume();
            }
          }}
          onConfirm={executeRestart}
        />
      )}

      {(snapshot.status === 'won' || snapshot.status === 'lost') && (
        <TimeAttackSummaryModal
          theme={theme}
          tier={tier}
          outcome={snapshot.status}
          score={snapshot.score}
          bestScore={Math.max(bestForTier, snapshot.score)}
          isNewBest={wasNewBest}
          levelsCleared={snapshot.levelsCleared}
          arrowsCleared={snapshot.arrowsCleared}
          remainingMs={snapshot.remainingTimeMs}
          coinsEarned={lastCoinsEarned}
          dailyCapReached={dailyCapReached}
          onReplay={executeRestart}
          onHub={onExitToTiers}
        />
      )}
    </div>
  );
};

export default TimeAttackShell;
