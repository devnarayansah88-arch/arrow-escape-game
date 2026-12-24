import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  KeyRound,
  Lightbulb,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import {
  createMechanicGameController,
  MechanicGameController,
  MechanicGameSnapshot,
} from '../game/mechanicGameController';
import { MechanicType } from '../game/mechanics';
import {
  getWorld4PrototypeLevel,
  WORLD_4_PROTOTYPE_LEVELS,
  World4Tier,
} from '../game/worlds/world4';
import { MechanicBoard } from './MechanicBoard';
import './world4-playtest.css';

type TierFilter = 'all' | World4Tier;

const TIER_FILTERS: readonly { id: TierFilter; label: string }[] = [
  { id: 'all', label: 'All (50)' },
  { id: 'advanced_entry', label: 'Entry' },
  { id: 'intermediate', label: 'Mid' },
  { id: 'advanced', label: 'Adv' },
  { id: 'expert', label: 'Expert' },
  { id: 'boss_finale', label: 'Finale' },
];

const MECHANIC_SHORT_NAMES: Readonly<Record<string, string>> = {
  portal: 'Portal',
  key: 'Key',
  locked_arrow: 'Lock',
  switch: 'Switch',
  gate: 'Gate',
  direction_changer: 'Redirect',
  moving_blocker: 'Blocker',
  stage_transition: 'Multi-Stage',
};

/**
 * DEVELOPMENT-ONLY World 4 (Logic Storm) Playtest Harness.
 *
 * - Never linked from production navigation.
 * - Never bundled in production builds (guarded by import.meta.env.DEV in main.tsx).
 * - Never reads or writes localStorage / production SaveData.
 */
export const World4PlaytestHarness: React.FC = () => {
  const [tierFilter, setTierFilter] = useState<TierFilter>('all');
  const [selectedLevelId, setSelectedLevelId] = useState<number | null>(null);
  const [snapshot, setSnapshot] = useState<MechanicGameSnapshot | null>(null);
  const [errorSeq, setErrorSeq] = useState(0);
  const [inSessionCompletedIds, setInSessionCompletedIds] = useState<Set<number>>(() => new Set());

  const controllerRef = useRef<MechanicGameController | null>(null);
  const unsubscribeRef = useRef<(() => void) | null>(null);
  const seenMechanicsRef = useRef<Set<MechanicType>>(new Set());

  const filteredLevels = useMemo(() => {
    if (tierFilter === 'all') return WORLD_4_PROTOTYPE_LEVELS;
    return WORLD_4_PROTOTYPE_LEVELS.filter((l) => l.tier === tierFilter);
  }, [tierFilter]);

  const disposeController = useCallback(() => {
    if (unsubscribeRef.current) {
      unsubscribeRef.current();
      unsubscribeRef.current = null;
    }
    controllerRef.current = null;
  }, []);

  const openLevel = useCallback(
    (levelId: number) => {
      const proto = getWorld4PrototypeLevel(levelId);
      if (!proto) return;

      disposeController();
      const ctrl = createMechanicGameController(
        {
          id: proto.id,
          name: proto.name,
          tierLabel: proto.tierLabel,
          boardSummary: proto.boardSummary,
          tutorial: proto.tutorial,
          config: proto.config,
          expectedMinMoves: proto.expectedMinMoves,
        },
        {
          seenMechanics: Array.from(seenMechanicsRef.current),
          duplicateTapGuardMs: 80,
        }
      );

      controllerRef.current = ctrl;
      const initialSnap = ctrl.getSnapshot();
      for (const m of initialSnap.seenMechanics) seenMechanicsRef.current.add(m);
      setSelectedLevelId(levelId);
      setSnapshot(initialSnap);

      unsubscribeRef.current = ctrl.subscribe((next) => {
        for (const m of next.seenMechanics) seenMechanicsRef.current.add(m);
        if (next.lastError) {
          setErrorSeq((s) => s + 1);
        }
        if (next.status === 'completed') {
          setInSessionCompletedIds((prev) => {
            if (prev.has(next.levelId)) return prev;
            const copy = new Set(prev);
            copy.add(next.levelId);
            return copy;
          });
        }
        setSnapshot(next);
      });

      try {
        window.history.pushState({ w4Playtest: true, levelId }, '');
      } catch {
        // Ignore restricted history contexts
      }
    },
    [disposeController]
  );

  const closeLevel = useCallback(() => {
    disposeController();
    setSelectedLevelId(null);
    setSnapshot(null);
  }, [disposeController]);

  useEffect(() => {
    return () => disposeController();
  }, [disposeController]);

  // Isolated Android back button handling for the dev harness
  useEffect(() => {
    const onPopState = () => {
      const ctrl = controllerRef.current;
      if (!ctrl) return;
      const snap = ctrl.getSnapshot();
      if (snap.status === 'playing' || snap.status === 'stage_clear') {
        ctrl.pause();
        try {
          window.history.pushState({ w4Playtest: true, levelId: snap.levelId }, '');
        } catch {
          // Ignore
        }
        return;
      }
      closeLevel();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [closeLevel]);

  const handleTapArrow = useCallback((arrowId: string) => {
    controllerRef.current?.tapArrow(arrowId);
  }, []);

  const handleWaitTick = useCallback(() => {
    controllerRef.current?.waitTick();
  }, []);

  const handleAdvanceStage = useCallback(() => {
    controllerRef.current?.advanceStage();
  }, []);

  const handleHint = useCallback(() => {
    controllerRef.current?.requestHint();
  }, []);

  const handleRestart = useCallback(() => {
    controllerRef.current?.restart();
  }, []);

  const handlePauseToggle = useCallback(() => {
    controllerRef.current?.togglePause();
  }, []);

  const handleDismissTip = useCallback(() => {
    controllerRef.current?.dismissTutorialTip();
  }, []);

  const hasNextLevel = selectedLevelId !== null && selectedLevelId < 200;

  if (!snapshot) {
    return (
      <div
        className="min-h-full w-full overflow-x-hidden overflow-y-auto px-4 pb-10 pt-safe text-slate-100"
        style={{ backgroundColor: '#050E1F' }}
      >
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-5 py-4">
          {/* Header */}
          <header className="flex flex-col gap-2 border-b border-sky-500/20 pb-4">
            <div className="flex items-center justify-between gap-3">
              <h1 className="font-display text-2xl font-extrabold tracking-tight text-white">
                Logic Storm Playtest
              </h1>
              <a
                href="/"
                className="flex min-h-[44px] shrink-0 items-center justify-center whitespace-nowrap rounded-xl border border-sky-400/35 bg-[#0B1E3D] px-3.5 text-xs font-semibold text-sky-100 transition-colors hover:bg-sky-900/60"
              >
                Exit to App
              </a>
            </div>
            <p className="text-xs leading-relaxed text-sky-200/80">
              Dev-only harness · Levels 151–200 · {inSessionCompletedIds.size}/50 cleared this
              session · Progress is not saved to production.
            </p>
          </header>

          {/* Tier Filter Bar */}
          <nav
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Filter prototype levels by tier"
          >
            {TIER_FILTERS.map((f) => {
              const active = tierFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setTierFilter(f.id)}
                  aria-pressed={active}
                  className={[
                    'min-h-[40px] whitespace-nowrap rounded-lg px-3 text-xs font-semibold cursor-pointer transition-colors',
                    active
                      ? 'bg-sky-500 text-[#051020]'
                      : 'bg-[#0B1E3D] text-sky-100 hover:bg-sky-900/60',
                  ].join(' ')}
                >
                  {f.label}
                </button>
              );
            })}
          </nav>

          {/* Level List */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredLevels.map((lvl) => {
              const cleared = inSessionCompletedIds.has(lvl.id);
              const mechSummary = lvl.mechanicTypes
                .map((t) => MECHANIC_SHORT_NAMES[t] ?? t)
                .join(' · ');
              return (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => openLevel(lvl.id)}
                  className="flex min-h-[76px] w-full flex-col items-start justify-between gap-1.5 rounded-xl border border-sky-500/25 bg-[#0B1E3D] p-3.5 text-left cursor-pointer transition-colors hover:border-cyan-400/60 hover:bg-[#0F2952] active:scale-[0.99]"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span className="truncate font-display text-sm font-bold text-white">
                      {lvl.id}. {lvl.name}
                    </span>
                    <span className="shrink-0 font-mono-num text-[11px] font-semibold text-cyan-300">
                      {cleared ? 'Cleared' : lvl.boardSummary}
                    </span>
                  </div>
                  <div className="w-full truncate text-[11px] text-sky-200/80">
                    {lvl.tierLabel} · {mechSummary}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const keyEntries = Object.keys(snapshot.state.switchStates).sort();
  const gateEntries = Object.keys(snapshot.state.gateStates).sort();
  const hasInventory =
    snapshot.state.ownedKeyIds.length > 0 ||
    snapshot.config.mechanics.some((m) => m.type === 'key');

  return (
    <div
      className="relative flex min-h-full w-full flex-col overflow-x-hidden overflow-y-auto text-slate-100"
      style={{ backgroundColor: '#050E1F' }}
    >
      {/* Top Bar */}
      <header className="pt-safe mx-auto flex w-full max-w-lg items-center justify-between gap-2 px-3 py-2.5">
        <button
          type="button"
          onClick={closeLevel}
          aria-label="Back to World 4 playtest list"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-[#0B1E3D] text-sky-100 cursor-pointer active:scale-95"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="min-w-0 flex-1 text-center">
          <div className="truncate font-display text-base font-extrabold leading-tight text-white">
            {snapshot.levelId}. {snapshot.levelName}
          </div>
          <p className="mt-0.5 truncate font-mono-num text-[11px] text-cyan-200/85">
            {snapshot.tierLabel} · Moves {snapshot.state.stepCount} · Prototype
          </p>
        </div>

        <button
          type="button"
          onClick={handlePauseToggle}
          aria-label={snapshot.status === 'paused' ? 'Resume playtest' : 'Pause playtest'}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-sky-400/30 bg-[#0B1E3D] text-sky-100 cursor-pointer active:scale-95"
        >
          {snapshot.status === 'paused' ? (
            <Play className="h-5 w-5" />
          ) : (
            <Pause className="h-5 w-5" />
          )}
        </button>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-lg flex-1 flex-col items-center justify-start gap-2.5 px-3 pb-safe">
        {/* Live State Strip (Keys / Switches / Gates) — unboxed inline text */}
        {(hasInventory || keyEntries.length > 0 || gateEntries.length > 0) && (
          <div
            className="flex w-full max-w-[460px] flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-xl border border-sky-500/20 bg-[#0B1E3D]/80 px-3 py-1.5 text-[11px]"
            aria-live="polite"
          >
            {hasInventory && (
              <span className="flex items-center gap-1 font-mono-num text-amber-200">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                {snapshot.state.ownedKeyIds.length > 0
                  ? `Keys: ${snapshot.state.ownedKeyIds.join(', ')}`
                  : 'Keys: none'}
              </span>
            )}
            {keyEntries.map((swId) => (
              <span key={swId} className="font-mono-num text-cyan-200">
                {swId}: {snapshot.state.switchStates[swId] ? 'ON' : 'OFF'}
              </span>
            ))}
            {gateEntries.map((gId) => (
              <span key={gId} className="font-mono-num text-sky-200">
                {gId}: {snapshot.state.gateStates[gId] ? 'OPEN' : 'CLOSED'}
              </span>
            ))}
          </div>
        )}

        {/* Tutorial Tip (compact, dismissible, never spoils full solution) */}
        {snapshot.activeTutorialTip && (
          <div
            className="flex w-full max-w-[460px] items-start justify-between gap-2 rounded-xl border border-cyan-400/35 bg-[#0B1E3D] px-3 py-2 text-xs text-sky-100"
            role="note"
          >
            <div className="min-w-0 flex-1">
              <span className="font-bold text-cyan-300">{snapshot.activeTutorialTip.title}: </span>
              <span className="text-sky-100/90">{snapshot.activeTutorialTip.message}</span>
            </div>
            <button
              type="button"
              onClick={handleDismissTip}
              aria-label="Dismiss tip"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sky-200/80 hover:bg-sky-900/60 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Board */}
        <MechanicBoard
          config={snapshot.config}
          state={snapshot.state}
          stagesProgress={snapshot.stagesProgress}
          outgoingTransition={snapshot.outgoingTransition}
          hintArrowId={snapshot.activeHint?.arrowId ?? null}
          errorArrowId={snapshot.lastError?.arrowId ?? null}
          errorSeq={errorSeq}
          disabled={snapshot.status === 'paused' || snapshot.status === 'completed'}
          onTapArrow={handleTapArrow}
          onAdvanceStage={handleAdvanceStage}
          canAdvanceStage={snapshot.canAdvanceStage}
        />

        {/* Event / Invalid Move Feedback */}
        <div
          className="flex min-h-[32px] w-full max-w-[460px] items-center justify-center text-center text-xs font-medium"
          role="status"
          aria-live="polite"
        >
          {snapshot.feedback ? (
            <span
              className={
                snapshot.feedback.kind === 'error'
                  ? 'text-rose-300'
                  : snapshot.feedback.kind === 'hint'
                    ? 'text-amber-200'
                    : snapshot.feedback.kind === 'complete'
                      ? 'text-emerald-300'
                      : 'text-cyan-200'
              }
            >
              {snapshot.feedback.message}
            </span>
          ) : (
            <span className="text-sky-300/60">
              {snapshot.remainingArrowsInStage} arrows left in stage
            </span>
          )}
        </div>

        {/* Player Controls (>= 44px touch targets) */}
        <div className="flex w-full max-w-[460px] flex-wrap items-center justify-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleHint}
            disabled={snapshot.status === 'paused' || snapshot.status === 'completed'}
            className="flex min-h-[44px] flex-1 basis-[92px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-amber-400/40 bg-[#0B1E3D] px-3 text-xs font-bold text-amber-200 cursor-pointer transition-colors hover:bg-[#132C54] disabled:cursor-default disabled:opacity-45"
          >
            <Lightbulb className="h-4 w-4" aria-hidden="true" />
            <span>Hint</span>
          </button>

          {snapshot.canWaitTick && (
            <button
              type="button"
              onClick={handleWaitTick}
              className="flex min-h-[44px] flex-1 basis-[104px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-cyan-400/45 bg-sky-900/50 px-3 text-xs font-bold text-cyan-100 cursor-pointer transition-colors hover:bg-sky-800/60"
            >
              <Clock className="h-4 w-4" aria-hidden="true" />
              <span>Wait Tick</span>
            </button>
          )}

          {snapshot.canAdvanceStage && (
            <button
              type="button"
              onClick={handleAdvanceStage}
              className="flex min-h-[44px] flex-1 basis-[128px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl bg-sky-500 px-3 text-xs font-bold text-[#051020] cursor-pointer transition-colors hover:bg-sky-400"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
              <span>Next Stage</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleRestart}
            className="flex min-h-[44px] flex-1 basis-[92px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-sky-400/35 bg-[#0B1E3D] px-3 text-xs font-bold text-sky-100 cursor-pointer transition-colors hover:bg-[#132C54]"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            <span>Restart</span>
          </button>
        </div>
      </main>

      {/* Pause Overlay */}
      {snapshot.status === 'paused' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#050E1F]/85 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Playtest paused"
        >
          <div className="flex w-full max-w-xs flex-col gap-3 rounded-2xl border border-cyan-400/40 bg-[#0B1E3D] p-5 text-center">
            <h2 className="font-display text-xl font-extrabold text-white">Paused</h2>
            <p className="text-xs text-sky-200/80">
              Level {snapshot.levelId} · {snapshot.levelName}
            </p>
            <button
              type="button"
              onClick={handlePauseToggle}
              className="min-h-[44px] w-full rounded-xl bg-sky-500 text-sm font-bold text-[#051020] cursor-pointer hover:bg-sky-400"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={handleRestart}
              className="min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#08142A] text-sm font-semibold text-sky-100 cursor-pointer hover:bg-sky-900/50"
            >
              Restart Level
            </button>
            <button
              type="button"
              onClick={closeLevel}
              className="min-h-[44px] w-full rounded-xl border border-sky-400/20 text-sm font-semibold text-sky-200 cursor-pointer hover:bg-sky-900/40"
            >
              Back to List
            </button>
          </div>
        </div>
      )}

      {/* Completion Overlay */}
      {snapshot.status === 'completed' && (
        <div
          className="fixed inset-0 z-40 flex items-center justify-center bg-[#050E1F]/85 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Prototype level completed"
        >
          <div className="flex w-full max-w-xs flex-col gap-3 rounded-2xl border border-emerald-400/45 bg-[#0B1E3D] p-5 text-center">
            <h2 className="font-display text-xl font-extrabold text-white">Level Cleared</h2>
            <p className="font-mono-num text-xs text-emerald-200">
              {snapshot.state.stepCount} moves
              {snapshot.expectedMinMoves !== undefined
                ? ` · Par ${snapshot.expectedMinMoves}`
                : ''}{' '}
              · Hints {snapshot.hintsUsed}
            </p>
            <p className="text-[11px] text-sky-200/75">
              Prototype playtest only — not saved to production progression.
            </p>
            {hasNextLevel && selectedLevelId !== null && (
              <button
                type="button"
                onClick={() => openLevel(selectedLevelId + 1)}
                className="min-h-[44px] w-full rounded-xl bg-sky-500 text-sm font-bold text-[#051020] cursor-pointer hover:bg-sky-400"
              >
                Next Prototype ({selectedLevelId + 1})
              </button>
            )}
            <button
              type="button"
              onClick={handleRestart}
              className="min-h-[44px] w-full rounded-xl border border-sky-400/35 bg-[#08142A] text-sm font-semibold text-sky-100 cursor-pointer hover:bg-sky-900/50"
            >
              Play Again
            </button>
            <button
              type="button"
              onClick={closeLevel}
              className="min-h-[44px] w-full rounded-xl border border-sky-400/20 text-sm font-semibold text-sky-200 cursor-pointer hover:bg-sky-900/40"
            >
              Back to List
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default World4PlaytestHarness;
