import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Coins,
  Heart,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  Shield,
  Sparkles,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { gameAudio } from '../../game/audio';
import { HINT_COST } from '../../game/economy';
import { loadLevel } from '../../game/levelLoader';
import {
  BossSnapshot,
  createBossChallengeController,
  getBossById,
  MODIFIER_META,
} from '../../game/modes/bossChallenge';
import { awardBossEncounterCoins, consumeHintForMode } from '../../game/modes/modeRewards';
import { ensureBossChallengeData, recordBossEncounterResult } from '../../game/modes/modeStorage';
import { BossId } from '../../game/modes/types';
import { ArrowTile, LevelDef, SaveData, ThemePalette } from '../../game/types';
import { getSkinById, getThemeConfettiPalette } from '../../game/themes';
import GameBoard from '../GameBoard';
import {
  BossConfirmModal,
  BossPauseModal,
  BossSummaryModal,
} from './BossChallengeModals';

interface BossChallengeShellProps {
  theme: ThemePalette;
  save: SaveData;
  bossId: BossId;
  platformMuted: boolean;
  adBusy: boolean;
  isPageVisible: boolean;
  onSaveChange: (updater: (prev: SaveData) => SaveData) => void;
  onToast: (msg: string) => void;
  onCoinPop: (delta: number) => void;
  onConfetti: (palette: string[]) => void;
  onToggleAudio: () => void;
  onExitToBosses: () => void;
  onExitToMenu: () => void;
  onGameplayActiveChange: (active: boolean) => void;
  onRegisterBackHandler: (handler: (() => boolean) | null) => void;
}

type ConfirmKind = 'none' | 'exit' | 'restart';

export const BossChallengeShell: React.FC<BossChallengeShellProps> = ({
  theme,
  save,
  bossId,
  platformMuted,
  adBusy,
  isPageVisible,
  onSaveChange,
  onToast,
  onCoinPop,
  onConfetti,
  onToggleAudio,
  onExitToBosses,
  onExitToMenu,
  onGameplayActiveChange,
  onRegisterBackHandler,
}) => {
  const controllerRef = useRef<ReturnType<typeof createBossChallengeController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createBossChallengeController();
  }
  const ctrl = controllerRef.current;

  const boss = useMemo(() => getBossById(bossId), [bossId]);
  const [snap, setSnap] = useState<BossSnapshot>(() => ctrl.init(bossId));
  const [loadingStage, setLoadingStage] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmKind, setConfirmKind] = useState<ConfirmKind>('none');
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [attemptKey, setAttemptKey] = useState<number>(0);
  const [pendingNextStage, setPendingNextStage] = useState<{
    level: LevelDef;
    stageLabel: string;
    modifierTitle?: string;
    modifierDesc?: string;
  } | null>(null);
  const [summaryMeta, setSummaryMeta] = useState<{
    bestScore: number;
    isNewBest: boolean;
    coinsEarned: number;
    dailyCapReached: boolean;
  } | null>(null);

  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;
  const finalizedRunIdRef = useRef<string | null>(null);
  const blockedClearTimerRef = useRef<number | null>(null);
  const exitTimersRef = useRef<number[]>([]);
  const exitingIdsRef = useRef<Set<number>>(new Set());
  const mountedRef = useRef(true);
  const stageReqIdRef = useRef(0);

  const activeSkin = useMemo(() => getSkinById(save.activeSkinId), [save.activeSkinId]);
  const audioOn = !platformMuted && (save.settings.sfxEnabled || save.settings.musicEnabled);

  const clearTimers = useCallback(() => {
    if (blockedClearTimerRef.current !== null) {
      window.clearTimeout(blockedClearTimerRef.current);
      blockedClearTimerRef.current = null;
    }
    for (const id of exitTimersRef.current) window.clearTimeout(id);
    exitTimersRef.current = [];
    exitingIdsRef.current = new Set();
    setExitingIds(new Set());
  }, []);

  const loadCurrentStage = useCallback(
    async (mode: 'ready' | 'transition') => {
      const reqId = ++stageReqIdRef.current;
      setLoadingStage(true);
      setLoadError(null);
      setPendingNextStage(null);

      let safety = 0;
      while (safety < 4) {
        safety += 1;
        const stage = ctrl.getCurrentStageConfig();
        if (!stage) {
          if (mountedRef.current && reqId === stageReqIdRef.current) {
            setSnap(ctrl.getSnapshot());
            setLoadingStage(false);
          }
          return;
        }
        try {
          const def = await loadLevel(stage.levelId);
          if (!mountedRef.current || reqId !== stageReqIdRef.current) return;

          if (mode === 'ready') {
            const loaded = ctrl.loadStageLevel(def);
            if (loaded.accepted) {
              setSnap(loaded.snapshot);
              setAttemptKey((k) => k + 1);
              setLoadingStage(false);
              return;
            }
            ctrl.skipCurrentStage('validation_failed');
          } else {
            // For Trickster stages with modifiers, show clear rule intro card before starting!
            if (stage.modifier) {
              const meta = MODIFIER_META[stage.modifier];
              setPendingNextStage({
                level: def,
                stageLabel: stage.label,
                modifierTitle: meta.title,
                modifierDesc: meta.description,
              });
              setSnap(ctrl.getSnapshot());
              setLoadingStage(false);
              return;
            }
            const entered = ctrl.enterNextStage(def, Date.now());
            if (entered.accepted) {
              setSnap(entered.snapshot);
              setAttemptKey((k) => k + 1);
              setLoadingStage(false);
              return;
            }
            ctrl.skipCurrentStage('validation_failed');
          }
        } catch {
          if (!mountedRef.current || reqId !== stageReqIdRef.current) return;
          ctrl.skipCurrentStage('load_error');
        }
      }

      if (mountedRef.current && reqId === stageReqIdRef.current) {
        setLoadError('Could not load boss stage.');
        setLoadingStage(false);
      }
    },
    [ctrl]
  );

  // Initialize whenever bossId changes
  useEffect(() => {
    mountedRef.current = true;
    clearTimers();
    finalizedRunIdRef.current = null;
    setSummaryMeta(null);
    setConfirmKind('none');
    setPendingNextStage(null);
    const initial = ctrl.init(bossId);
    setSnap(initial);
    void loadCurrentStage('ready');

    return () => {
      mountedRef.current = false;
      clearTimers();
    };
  }, [bossId, ctrl, clearTimers, loadCurrentStage]);

  // Finalize rewards and records exactly once per encounter runId
  const finalizeEncounter = useCallback(
    (finalSnap: BossSnapshot) => {
      if (finalSnap.status !== 'boss_defeated' && finalSnap.status !== 'lost') return;
      if (finalizedRunIdRef.current === finalSnap.runId) return;
      finalizedRunIdRef.current = finalSnap.runId;

      const prevBc = ensureBossChallengeData(saveRef.current);
      const prevBest = prevBc.bosses[finalSnap.bossId].bestScore;
      const isWon = finalSnap.status === 'boss_defeated';
      const isNewBest = isWon && finalSnap.score > prevBest;

      let nextSave = recordBossEncounterResult(saveRef.current, {
        bossId: finalSnap.bossId,
        outcome: isWon ? 'boss_defeated' : 'lost',
        score: finalSnap.score,
        stagesCleared: finalSnap.stagesCleared,
        remainingMoves: finalSnap.movesRemaining,
        remainingLives: finalSnap.lives,
        arrowsCleared: finalSnap.arrowsCleared,
        durationMs: finalSnap.elapsedMs,
      });

      const reward = awardBossEncounterCoins(nextSave, {
        bossId: finalSnap.bossId,
        outcome: isWon ? 'boss_defeated' : 'lost',
        runId: finalSnap.runId,
      });
      nextSave = reward.nextSave;

      saveRef.current = nextSave;
      onSaveChange(() => nextSave);

      if (reward.coinsAwarded > 0) {
        onCoinPop(reward.coinsAwarded);
      }

      if (isWon) {
        gameAudio.playWin();
        onConfetti(getThemeConfettiPalette(theme));
      } else {
        gameAudio.playLose();
      }

      setSummaryMeta({
        bestScore: Math.max(prevBest, isWon ? finalSnap.score : prevBest),
        isNewBest,
        coinsEarned: reward.coinsAwarded,
        dailyCapReached: reward.dailyCapReached,
      });
    },
    [onSaveChange, onCoinPop, onConfetti, theme]
  );

  // Sync terminal state just in case a skip finishes the encounter
  useEffect(() => {
    if (snap.status === 'boss_defeated' || snap.status === 'lost') {
      finalizeEncounter(snap);
    }
  }, [snap, finalizeEncounter]);

  // Report active gameplay state to App.tsx for CrazyGames SDK ownership
  const isActivelyPlaying = snap.status === 'playing' && confirmKind === 'none' && !loadingStage;
  useEffect(() => {
    onGameplayActiveChange(isActivelyPlaying);
    return () => onGameplayActiveChange(false);
  }, [isActivelyPlaying, onGameplayActiveChange]);

  // Auto-pause when tab hides or ad plays
  useEffect(() => {
    if ((!isPageVisible || adBusy) && snap.status === 'playing') {
      const res = ctrl.pause(Date.now());
      if (res.accepted) setSnap(res.snapshot);
    }
  }, [isPageVisible, adBusy, snap.status, ctrl]);

  // Register Android Back handler with existing single popstate listener in App.tsx
  useEffect(() => {
    onRegisterBackHandler(() => {
      if (confirmKind !== 'none') {
        setConfirmKind('none');
        return true;
      }
      if (snap.status === 'playing') {
        const res = ctrl.pause(Date.now());
        if (res.accepted) setSnap(res.snapshot);
        return true;
      }
      if (snap.status === 'paused') {
        const res = ctrl.resume(Date.now());
        if (res.accepted) setSnap(res.snapshot);
        return true;
      }
      if (snap.status === 'stage_transition' || pendingNextStage) {
        setConfirmKind('exit');
        return true;
      }
      onExitToBosses();
      return true;
    });
    return () => onRegisterBackHandler(null);
  }, [confirmKind, snap.status, pendingNextStage, ctrl, onExitToBosses, onRegisterBackHandler]);

  const handleStart = useCallback(() => {
    gameAudio.unlock();
    gameAudio.playUi();
    const res = ctrl.start(Date.now());
    if (res.accepted) setSnap(res.snapshot);
  }, [ctrl]);

  const handleStartPendingStage = useCallback(() => {
    if (!pendingNextStage) return;
    gameAudio.unlock();
    gameAudio.playUi();
    const entered = ctrl.enterNextStage(pendingNextStage.level, Date.now());
    setPendingNextStage(null);
    if (entered.accepted) {
      setSnap(entered.snapshot);
      setAttemptKey((k) => k + 1);
    }
  }, [ctrl, pendingNextStage]);

  const handlePause = useCallback(() => {
    gameAudio.playUi();
    const res = ctrl.pause(Date.now());
    if (res.accepted) setSnap(res.snapshot);
  }, [ctrl]);

  const handleResume = useCallback(() => {
    gameAudio.playUi();
    const res = ctrl.resume(Date.now());
    if (res.accepted) setSnap(res.snapshot);
  }, [ctrl]);

  const handleRestartConfirmed = useCallback(() => {
    clearTimers();
    finalizedRunIdRef.current = null;
    setSummaryMeta(null);
    setConfirmKind('none');
    setPendingNextStage(null);
    const res = ctrl.restart();
    if (res.accepted) {
      setSnap(res.snapshot);
      void loadCurrentStage('ready');
    }
  }, [clearTimers, ctrl, loadCurrentStage]);

  const handleTileTap = useCallback(
    (tile: ArrowTile) => {
      if (adBusy || confirmKind !== 'none' || loadingStage) return;
      gameAudio.unlock();

      const res = ctrl.handleAction({
        type: 'tap',
        tileId: tile.id,
        nowMs: Date.now(),
      });
      if (!res.accepted) return;

      const next = res.snapshot;
      setSnap(next);

      if (next.lastOutcome === 'cleared' || next.lastOutcome === 'stage_won') {
        gameAudio.playClear(Math.min(8, next.stageClears));
        const nextExiting = new Set(exitingIdsRef.current);
        nextExiting.add(tile.id);
        exitingIdsRef.current = nextExiting;
        setExitingIds(new Set(nextExiting));

        const tid = window.setTimeout(() => {
          const copy = new Set(exitingIdsRef.current);
          copy.delete(tile.id);
          exitingIdsRef.current = copy;
          setExitingIds(new Set(copy));
          exitTimersRef.current = exitTimersRef.current.filter((id) => id !== tid);
        }, 360);
        exitTimersRef.current.push(tid);

        if (next.status === 'stage_transition') {
          onToast(`Stage cleared! +${next.lastStageScore} pts`);
          const transTimer = window.setTimeout(() => {
            if (mountedRef.current) void loadCurrentStage('transition');
          }, 340);
          exitTimersRef.current.push(transTimer);
        } else if (next.status === 'boss_defeated') {
          finalizeEncounter(next);
        }
      } else if (next.lastOutcome === 'blocked' || next.lastOutcome === 'modifier_blocked') {
        gameAudio.playBlocked();
        if (next.lastOutcome === 'modifier_blocked' && next.lastModifierViolation) {
          onToast(next.lastModifierViolation);
        }
        if (blockedClearTimerRef.current !== null) {
          window.clearTimeout(blockedClearTimerRef.current);
        }
        blockedClearTimerRef.current = window.setTimeout(() => {
          ctrl.clearTransientFeedback();
          if (mountedRef.current) setSnap(ctrl.getSnapshot());
        }, 520);

        if (next.status === 'lost') {
          finalizeEncounter(next);
        }
      }
    },
    [adBusy, confirmKind, loadingStage, ctrl, loadCurrentStage, finalizeEncounter, onToast]
  );

  const handleHint = useCallback(() => {
    if (snap.status !== 'playing' || confirmKind !== 'none' || adBusy) return;
    gameAudio.unlock();

    const levelId = snap.currentLevelId ?? 1;
    const spend = consumeHintForMode(saveRef.current, levelId);
    if (!spend.ok) {
      gameAudio.playBlocked();
      onToast(`Insufficient coins — need ${HINT_COST}c`);
      return;
    }

    const res = ctrl.handleAction({ type: 'hint', nowMs: Date.now() });
    if (!res.accepted) {
      onToast('No hint available');
      return;
    }

    saveRef.current = spend.nextSave;
    onSaveChange(() => spend.nextSave);
    setSnap(res.snapshot);
    gameAudio.playHint();
    if (!spend.usedFreeHint && spend.coinsSpent > 0) {
      onCoinPop(-spend.coinsSpent);
      onToast(`Hint used (-${spend.coinsSpent} coins)`);
    }
  }, [snap.status, snap.currentLevelId, confirmKind, adBusy, ctrl, onSaveChange, onCoinPop, onToast]);

  const bossRecord = ensureBossChallengeData(save).bosses[bossId];
  const displayTiles = useMemo(
    () => snap.tiles.map((t) => ({ ...t })) as ArrowTile[],
    [snap.tiles]
  );
  const blockedEffect = useMemo(
    () => (snap.blockedEffect ? { ...snap.blockedEffect } : null),
    [snap.blockedEffect]
  );

  const currentStageNum = Math.min(snap.totalStages, snap.stagesCleared + 1);

  const renderProgressSegments = () => (
    <div
      className="flex w-full items-center gap-1.5"
      aria-label={`Encounter progress: ${snap.stagesCleared} of ${snap.totalStages} stages cleared`}
    >
      {boss.stages.map((st) => {
        const cleared = st.stageIndex < snap.stagesCleared;
        const active = st.stageIndex === snap.stageIndex && snap.status !== 'boss_defeated';
        return (
          <div
            key={st.stageIndex}
            className="h-2 flex-1 rounded-full transition-colors"
            style={{
              backgroundColor: cleared
                ? theme.success
                : active
                  ? theme.accent
                  : theme.surfaceBorder,
            }}
          />
        );
      })}
    </div>
  );

  /* -------------------- Pre-encounter Intro Screen -------------------- */
  if (snap.status === 'ready') {
    return (
      <div
        className="anim-screen flex min-h-full w-full flex-col"
        style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
      >
        <header className="pt-safe mx-auto flex w-full max-w-2xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={onExitToBosses}
            aria-label="Back to boss select"
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="text-center">
            <h1 className="font-display text-lg font-extrabold leading-none">{boss.name}</h1>
            <p className="mt-1 text-[11px] font-semibold" style={{ color: theme.accent }}>
              {boss.difficultyLabel} · {boss.title}
            </p>
          </div>

          <div
            className="flex h-11 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </header>

        <main className="pb-safe mx-auto flex w-full max-w-md flex-1 flex-col gap-4 px-4 pb-8 pt-2">
          <section
            className="rounded-2xl p-4"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <div className="flex items-center gap-3">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
              >
                {boss.resourceKind === 'lives' ? (
                  <Heart className="h-5 w-5 fill-current" />
                ) : boss.id === 'trickster' ? (
                  <Sparkles className="h-5 w-5" />
                ) : (
                  <Shield className="h-5 w-5" />
                )}
              </div>
              <div>
                <h2 className="font-display text-base font-extrabold">{boss.themeSummary}</h2>
                <p className="mt-0.5 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                  {boss.ruleSummary}
                </p>
              </div>
            </div>

            {bossRecord.bestScore > 0 && (
              <div
                className="mt-3 flex items-center justify-between rounded-xl px-3 py-2 font-mono-num text-xs"
                style={{ backgroundColor: theme.cellBg }}
              >
                <span style={{ color: theme.textSecondary }}>
                  {bossRecord.defeated ? `Defeated ${bossRecord.defeats}×` : `Attempts: ${bossRecord.attempts}`}
                </span>
                <span className="font-bold" style={{ color: theme.success }}>
                  Best {bossRecord.bestScore.toLocaleString()} pts
                </span>
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2.5">
            <h3 className="px-1 text-xs font-bold uppercase tracking-wider" style={{ color: theme.textSecondary }}>
              3-Stage Encounter
            </h3>
            {boss.stages.map((st) => {
              const mod = st.modifier ? MODIFIER_META[st.modifier] : null;
              return (
                <div
                  key={st.stageIndex}
                  className="rounded-2xl p-3.5"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    border: `1px solid ${theme.surfaceBorder}`,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-md font-mono-num text-[11px] font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        {st.stageIndex + 1}
                      </span>
                      <span className="font-display text-sm font-bold">{st.label}</span>
                    </div>
                    <span className="font-mono-num text-[11px] font-semibold" style={{ color: theme.textSecondary }}>
                      {boss.resourceKind === 'moves'
                        ? `Arrows +${st.moveSlack}`
                        : `Shared ${boss.startingLives} Lives`}
                    </span>
                  </div>
                  {mod && (
                    <p className="mt-2 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                      <span className="font-bold" style={{ color: theme.accent }}>
                        {mod.title}:
                      </span>{' '}
                      {mod.description}
                    </p>
                  )}
                </div>
              );
            })}
          </section>

          {loadError && (
            <p className="text-center text-xs font-semibold" style={{ color: theme.danger }}>
              {loadError}
            </p>
          )}

          <button
            type="button"
            disabled={loadingStage || Boolean(loadError)}
            onClick={handleStart}
            className="mt-auto flex h-13 w-full items-center justify-center gap-2 rounded-2xl text-sm font-extrabold cursor-pointer transition-transform active:scale-[0.98] disabled:opacity-60"
            style={{ backgroundColor: theme.accent, color: theme.accentText }}
          >
            <Swords className="h-4 w-4" />
            <span>{loadingStage ? 'Validating Stages...' : 'Begin Encounter'}</span>
          </button>
        </main>
      </div>
    );
  }

  /* -------------------- Active Gameplay Shell -------------------- */
  return (
    <div
      className="anim-screen flex h-full min-h-full w-full flex-col select-none"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      {/* Top Bar */}
      <header className="pt-safe mx-auto flex w-full max-w-2xl flex-col gap-2 px-3 pb-2 pt-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              if (snap.status === 'playing' || snap.status === 'stage_transition' || pendingNextStage) {
                setConfirmKind('exit');
              } else {
                onExitToBosses();
              }
            }}
            aria-label="Exit boss encounter"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="truncate font-display text-sm font-extrabold leading-none">
              {boss.name} · {currentStageNum}/{snap.totalStages}
            </div>
            <div
              className="mt-1 font-mono-num text-[11px] font-semibold leading-none"
              style={{ color: theme.textSecondary }}
            >
              {snap.stageLabel} · {snap.score.toLocaleString()} pts
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleAudio}
              aria-label={audioOn ? 'Mute audio' : 'Unmute audio'}
              className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer active:scale-95"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              {audioOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4 opacity-60" />}
            </button>
            <button
              type="button"
              onClick={handlePause}
              disabled={snap.status !== 'playing'}
              aria-label="Pause encounter"
              className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer active:scale-95 disabled:opacity-50"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              <Pause className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Visual Encounter Progress Bar */}
        {renderProgressSegments()}

        {/* Resource + Modifier Strip */}
        <div className="flex items-center justify-between gap-2">
          {boss.resourceKind === 'lives' ? (
            <div
              className="flex h-9 items-center gap-1 rounded-xl px-2.5"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
              aria-label={`${snap.lives} of ${snap.maxLives} lives remaining`}
            >
              {Array.from({ length: snap.maxLives }).map((_, i) => (
                <Heart
                  key={i}
                  className={`h-4 w-4 ${i < snap.lives ? 'fill-current' : 'opacity-25'}`}
                  style={{ color: i < snap.lives ? theme.danger : theme.textSecondary }}
                />
              ))}
            </div>
          ) : (
            <div
              className="flex h-9 items-center gap-1.5 rounded-xl px-3 font-mono-num text-xs font-bold"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${snap.movesRemaining <= 3 ? theme.danger : theme.surfaceBorder}`,
                color: snap.movesRemaining <= 3 ? theme.danger : theme.textPrimary,
              }}
            >
              <span>Moves</span>
              <span>{snap.movesRemaining}/{snap.moveBudget}</span>
            </div>
          )}

          {snap.activeModifierLabel && (
            <div
              className="flex h-9 min-w-0 items-center gap-1.5 rounded-xl px-3 text-xs font-bold"
              style={{
                backgroundColor: theme.accentSoft,
                color: theme.accent,
              }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{snap.activeModifierLabel}</span>
            </div>
          )}

          <div
            className="flex h-9 items-center gap-1.5 rounded-xl px-2.5 font-mono-num text-xs font-bold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </div>
      </header>

      {/* Main Board Area */}
      <main className="relative flex flex-1 items-center justify-center overflow-hidden px-3 py-2">
        {pendingNextStage ? (
          <div
            className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-xl"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.accent}`,
            }}
          >
            <div
              className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
            >
              <Sparkles className="h-5 w-5" />
            </div>
            <p className="mt-2 font-mono-num text-[11px] font-bold" style={{ color: theme.success }}>
              Stage {snap.stagesCleared} Cleared <Check className="inline h-3.5 w-3.5" />
            </p>
            <h2 className="font-display mt-1 text-xl font-extrabold">
              Stage {snap.stagesCleared + 1}: {pendingNextStage.stageLabel}
            </h2>
            {pendingNextStage.modifierTitle && (
              <div
                className="mt-3 rounded-2xl p-3 text-left"
                style={{ backgroundColor: theme.cellBg }}
              >
                <div className="text-xs font-extrabold" style={{ color: theme.accent }}>
                  Modifier: {pendingNextStage.modifierTitle}
                </div>
                <p className="mt-1 text-xs leading-relaxed" style={{ color: theme.textSecondary }}>
                  {pendingNextStage.modifierDesc}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={handleStartPendingStage}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98]"
              style={{ backgroundColor: theme.accent, color: theme.accentText }}
            >
              <Play className="h-4 w-4 fill-current" />
              Start Stage {snap.stagesCleared + 1}
            </button>
          </div>
        ) : snap.boardSize > 0 ? (
          <GameBoard
            size={snap.boardSize}
            tiles={displayTiles}
            theme={theme}
            exitingIds={exitingIds}
            blockedEffect={blockedEffect}
            hintTileId={snap.hintTileId}
            showBlockGuide={save.settings.showBlockGuide}
            onTileTap={(tile) => handleTileTap(tile)}
            levelKey={`${snap.bossId}-${snap.stageIndex}-${attemptKey}`}
            skinId={activeSkin.id}
            skinGlowColor={activeSkin.glowColor}
          />
        ) : (
          <span className="text-xs font-semibold opacity-70">Loading stage...</span>
        )}
      </main>

      {/* Bottom Controls (NO Undo) */}
      <footer className="pb-safe mx-auto flex w-full max-w-md items-center justify-center gap-3 px-4 pb-4 pt-1">
        <button
          type="button"
          onClick={handleHint}
          disabled={snap.status !== 'playing' || confirmKind !== 'none' || loadingStage}
          className="flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer active:scale-[0.98] disabled:opacity-50"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <Lightbulb className="h-4 w-4" style={{ color: theme.gold }} />
          <span>Hint</span>
          <span className="font-mono-num text-[11px] opacity-70">
            {save.freeHints > 0 ? `${save.freeHints} free` : `${HINT_COST}c`}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setConfirmKind('restart')}
          disabled={loadingStage}
          aria-label="Restart encounter"
          className="flex h-12 w-14 shrink-0 items-center justify-center rounded-2xl cursor-pointer active:scale-[0.98] disabled:opacity-50"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <RotateCcw className="h-4 w-4" />
        </button>
      </footer>

      {/* Modals */}
      {snap.status === 'paused' && confirmKind === 'none' && (
        <BossPauseModal
          theme={theme}
          bossName={boss.name}
          stageNumber={currentStageNum}
          totalStages={snap.totalStages}
          score={snap.score}
          onResume={handleResume}
          onRestart={() => setConfirmKind('restart')}
          onBackToBosses={() => setConfirmKind('exit')}
          onHome={onExitToMenu}
        />
      )}

      {confirmKind === 'exit' && (
        <BossConfirmModal
          theme={theme}
          title="Leave Encounter?"
          body="Your current boss progress in this run will be lost. Saved best records remain safe."
          cancelLabel="Keep Fighting"
          confirmLabel="Exit to Boss Select"
          destructive
          onCancel={() => setConfirmKind('none')}
          onConfirm={() => {
            setConfirmKind('none');
            onExitToBosses();
          }}
        />
      )}

      {confirmKind === 'restart' && (
        <BossConfirmModal
          theme={theme}
          title="Restart Encounter?"
          body="This resets back to Stage 1 with fresh resources and zero score."
          cancelLabel="Cancel"
          confirmLabel="Restart from Stage 1"
          destructive
          onCancel={() => setConfirmKind('none')}
          onConfirm={handleRestartConfirmed}
        />
      )}

      {(snap.status === 'boss_defeated' || snap.status === 'lost') && summaryMeta && (
        <BossSummaryModal
          theme={theme}
          bossName={boss.name}
          outcome={snap.status}
          failureReason={snap.failureReason}
          score={snap.score}
          bestScore={summaryMeta.bestScore}
          isNewBest={summaryMeta.isNewBest}
          stagesCleared={snap.stagesCleared}
          totalStages={snap.totalStages}
          arrowsCleared={snap.arrowsCleared}
          defeatBonusScore={snap.defeatBonusScore}
          coinsEarned={summaryMeta.coinsEarned}
          dailyCapReached={summaryMeta.dailyCapReached}
          onRetry={handleRestartConfirmed}
          onBackToBosses={onExitToBosses}
        />
      )}
    </div>
  );
};

export default BossChallengeShell;
