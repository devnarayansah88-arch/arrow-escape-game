import React, { useEffect, useState } from 'react';
import { ArrowLeft, Coins, Lightbulb, Lock, Sparkles, Star } from 'lucide-react';
import { CLASSIC_TOTAL_LEVELS, getStaticLevelMeta } from '../game/levelMeta';
import { getCachedLevel, isWorldLoaded, preloadWorld } from '../game/levelLoader';
import {
  getCompletedCount,
  getTotalStars,
  getWorldProgress,
  getWorldUnlockState,
} from '../game/storage';
import { DifficultyTier, SaveData, ThemePalette } from '../game/types';
import {
  getWorldForLevel,
  IMPLEMENTED_LEVELS,
  MECHANIC_TAG_LABELS,
  PLANNED_TOTAL_LEVELS,
  WORLDS,
} from '../game/worlds';

interface LevelSelectProps {
  theme: ThemePalette;
  save: SaveData;
  onBack: () => void;
  onSelectLevel: (id: number) => void;
}

const TIER_TABS: Array<{ id: 'all' | DifficultyTier; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'easy', label: 'Easy' },
  { id: 'medium', label: 'Medium' },
  { id: 'hard', label: 'Hard' },
  { id: 'expert', label: 'Expert' },
];

export const LevelSelectScreen: React.FC<LevelSelectProps> = ({
  theme,
  save,
  onBack,
  onSelectLevel,
}) => {
  const initialWorld = getWorldForLevel(Math.min(save.unlockedLevel, IMPLEMENTED_LEVELS)).id;
  const [selectedWorldId, setSelectedWorldId] = useState<number>(initialWorld);
  const [filter, setFilter] = useState<'all' | DifficultyTier>('all');
  const [loadingWorldId, setLoadingWorldId] = useState<number | null>(null);
  const [loadedTick, setLoadedTick] = useState(0);

  const activeWorld = WORLDS.find((w) => w.id === selectedWorldId) ?? WORLDS[0];
  const activeUnlock = getWorldUnlockState(save, activeWorld);
  const worldStats = getWorldProgress(save, activeWorld);
  const completedCount = getCompletedCount(save);
  const totalStars = getTotalStars(save);

  useEffect(() => {
    if (!activeWorld.implemented || isWorldLoaded(activeWorld.id)) return;
    let alive = true;
    setLoadingWorldId(activeWorld.id);
    preloadWorld(activeWorld.id)
      .then(() => {
        if (alive) {
          setLoadingWorldId(null);
          setLoadedTick((t) => t + 1);
        }
      })
      .catch(() => {
        if (alive) setLoadingWorldId(null);
      });
    return () => {
      alive = false;
    };
  }, [activeWorld.id, activeWorld.implemented]);

  const levels = activeWorld.implemented
    ? Array.from(
        { length: activeWorld.endLevel - activeWorld.startLevel + 1 },
        (_, i) => {
          const id = activeWorld.startLevel + i;
          if (id <= CLASSIC_TOTAL_LEVELS) {
            const meta = getStaticLevelMeta(id);
            return { id, size: meta.size, tier: meta.tier, ready: true };
          }
          const loaded = getCachedLevel(id);
          return {
            id,
            size: loaded?.size ?? 0,
            tier: 'very_hard' as DifficultyTier,
            ready: loaded !== null,
          };
        }
      ).filter((lv) => filter === 'all' || lv.tier === filter)
    : [];

  void loadedTick;

  const worldPct = Math.round((worldStats.cleared / Math.max(1, worldStats.total)) * 100);
  const showClassicTierTabs = activeWorld.id <= 2;
  const isUpcoming = activeUnlock.status === 'upcoming';
  const isFutureLocked = activeUnlock.status === 'locked_future';

  return (
    <div
      className="anim-screen flex min-h-full w-full flex-col"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <header
        className="pt-safe sticky top-0 z-30 border-b backdrop-blur-md"
        style={{
          backgroundColor: `${theme.canvasBg}EE`,
          borderColor: theme.surfaceBorder,
        }}
      >
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-3 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back to main menu"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 text-center">
            <h1 className="font-display truncate text-lg font-bold">Select World & Level</h1>
            <p className="font-mono-num text-[11px]" style={{ color: theme.textSecondary }}>
              {completedCount}/{IMPLEMENTED_LEVELS} playable cleared · {PLANNED_TOTAL_LEVELS} planned
            </p>
          </div>

          <div className="flex min-w-[44px] shrink-0 items-center justify-end gap-1 font-mono-num text-sm font-semibold">
            <Star className="h-4 w-4 fill-current" style={{ color: theme.gold }} />
            <span>{totalStars}</span>
          </div>
        </div>

        {/* Scalable 10-World Horizontal Snap Selector */}
        <div className="mx-auto w-full max-w-5xl overflow-x-auto px-4 pb-2.5 snap-x snap-mandatory">
          <div className="flex w-max gap-2">
            {WORLDS.map((w) => {
              const selected = w.id === selectedWorldId;
              const stats = getWorldProgress(save, w);
              const evalState = getWorldUnlockState(save, w);
              const upcoming = evalState.status === 'upcoming';
              const playableUnlocked = evalState.playable;

              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    setSelectedWorldId(w.id);
                    setFilter('all');
                  }}
                  className="snap-start relative flex min-w-[138px] flex-col items-start gap-0.5 overflow-hidden rounded-xl px-3 py-2 text-left cursor-pointer transition-transform active:scale-[0.98] whitespace-nowrap"
                  style={{
                    backgroundColor: selected
                      ? upcoming
                        ? '#0B1E3D'
                        : theme.accent
                      : theme.surfaceBg,
                    color: selected
                      ? upcoming
                        ? '#E0F2FE'
                        : theme.accentText
                      : theme.textPrimary,
                    border: `1.5px solid ${
                      selected
                        ? upcoming
                          ? '#22D3EE'
                          : theme.accent
                        : upcoming
                          ? `${w.accent.primary}80`
                          : theme.surfaceBorder
                    }`,
                    opacity: w.implemented ? 1 : upcoming ? 0.94 : 0.72,
                  }}
                  aria-label={`World ${w.id}: ${w.name}, ${
                    upcoming
                      ? 'upcoming'
                      : !w.implemented
                        ? 'locked future world'
                        : playableUnlocked
                          ? `${stats.cleared} of ${stats.total} cleared`
                          : 'locked'
                  }`}
                >
                  {/* Top visual accent strip */}
                  <span
                    className="pointer-events-none absolute inset-x-0 top-0 h-0.5"
                    style={{
                      background: upcoming
                        ? `linear-gradient(90deg, ${w.accent.primary}, ${w.accent.secondary})`
                        : w.accent.primary,
                      opacity: selected ? 1 : 0.75,
                    }}
                    aria-hidden="true"
                  />

                  <div className="flex w-full items-center justify-between gap-2 text-[11px] font-bold">
                    <span>W{w.id}</span>
                    {upcoming ? (
                      <span
                        className="inline-flex items-center gap-0.5 text-[10px] font-extrabold uppercase tracking-wide"
                        style={{ color: selected ? '#22D3EE' : w.accent.primary }}
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        Soon
                      </span>
                    ) : !w.implemented ? (
                      <Lock className="h-3 w-3 opacity-80" />
                    ) : !playableUnlocked ? (
                      <Lock className="h-3 w-3 opacity-70" />
                    ) : (
                      <span className="font-mono-num opacity-90">
                        {stats.cleared}/{stats.total}
                      </span>
                    )}
                  </div>

                  <div className="text-xs font-semibold leading-tight">{w.name}</div>

                  <div
                    className="font-mono-num text-[10px]"
                    style={{ opacity: selected ? 0.88 : 0.68 }}
                  >
                    {w.startLevel}–{w.endLevel}
                    {upcoming ? ' · Preview' : !w.implemented ? ' · Locked' : ''}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tier Filter (classic Worlds 1–2 only) */}
        {showClassicTierTabs && (
          <div className="mx-auto w-full max-w-5xl overflow-x-auto px-4 pb-3">
            <div className="flex w-max min-w-full gap-1.5 sm:w-full">
              {TIER_TABS.filter(
                (t) =>
                  t.id === 'all' ||
                  (activeWorld.id === 1 && (t.id === 'easy' || t.id === 'medium' || t.id === 'hard')) ||
                  (activeWorld.id === 2 && (t.id === 'hard' || t.id === 'expert'))
              ).map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className="flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                    style={{
                      backgroundColor: active ? theme.accentSoft : theme.surfaceBg,
                      color: active ? theme.accent : theme.textSecondary,
                      border: `1px solid ${active ? theme.accent : theme.surfaceBorder}`,
                    }}
                  >
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-4 pb-safe">
        {/* Selected World Summary Card */}
        <div
          className="relative mb-4 overflow-hidden rounded-2xl p-4"
          style={{
            backgroundColor: isUpcoming ? '#0B1E3D' : theme.surfaceBg,
            color: isUpcoming ? '#F0F9FF' : theme.textPrimary,
            border: `1px solid ${isUpcoming ? '#0EA5E966' : theme.surfaceBorder}`,
          }}
        >
          {isUpcoming && (
            <div
              className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full opacity-25 blur-2xl"
              style={{
                background: 'radial-gradient(circle, #22D3EE 0%, #0EA5E9 55%, transparent 100%)',
              }}
              aria-hidden="true"
            />
          )}

          <div className="relative flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-base font-extrabold">
                  World {activeWorld.id}: {activeWorld.name}
                </h2>
                <span
                  className="rounded-lg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                  style={{
                    backgroundColor: activeWorld.implemented
                      ? theme.accentSoft
                      : isUpcoming
                        ? 'rgba(34, 211, 238, 0.16)'
                        : theme.cellBg,
                    color: activeWorld.implemented
                      ? theme.accent
                      : isUpcoming
                        ? '#22D3EE'
                        : theme.textSecondary,
                    border: isUpcoming ? '1px solid rgba(34, 211, 238, 0.35)' : undefined,
                  }}
                >
                  {activeWorld.implemented
                    ? activeUnlock.unlocked
                      ? 'Playable'
                      : 'Locked'
                    : isUpcoming
                      ? 'Upcoming'
                      : 'Future · Locked'}
                </span>
                <span
                  className="rounded-lg px-2 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: isUpcoming ? 'rgba(14, 165, 233, 0.18)' : theme.cellBg,
                    color: isUpcoming ? '#BAE6FD' : theme.textSecondary,
                  }}
                >
                  {activeWorld.difficulty.label} · {activeWorld.board.gridRange}
                </span>
              </div>
              <p
                className="mt-1 text-xs leading-relaxed"
                style={{ color: isUpcoming ? '#CBD5E1' : theme.textSecondary }}
              >
                {activeWorld.subtitle}
              </p>
            </div>

            {activeWorld.implemented && (
              <div className="flex flex-wrap items-center gap-3 font-mono-num text-xs font-semibold">
                <span style={{ color: theme.success }}>
                  {worldStats.cleared}/{worldStats.total} cleared
                </span>
                <span className="flex items-center gap-1">
                  <Star className="h-3.5 w-3.5 fill-current" style={{ color: theme.gold }} />
                  {worldStats.stars}/{worldStats.maxStars}
                </span>
                <span style={{ color: theme.textSecondary }} title="Perfect clears (0 mistakes)">
                  {worldStats.perfectClears}★P
                </span>
                <span style={{ color: theme.accent }} title="No-hint clears">
                  {worldStats.noHintClears} NH
                </span>
              </div>
            )}
          </div>

          {activeWorld.implemented && (
            <div
              className="mt-3 h-1.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: theme.surfaceBorder }}
            >
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{ width: `${worldPct}%`, backgroundColor: theme.success }}
              />
            </div>
          )}

          {!activeWorld.implemented && (
            <div
              className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium"
              style={{ color: isUpcoming ? '#BAE6FD' : theme.textSecondary }}
            >
              <span className="inline-flex items-center gap-1 font-mono-num">
                <Coins className="h-3 w-3" style={{ color: isUpcoming ? '#22D3EE' : theme.gold }} />
                Clear reward: {activeWorld.completionReward.coins}c
              </span>
              <span className="inline-flex items-center gap-1 font-mono-num">
                <Lightbulb className="h-3 w-3" style={{ color: isUpcoming ? '#22D3EE' : theme.accent }} />
                +{activeWorld.completionReward.freeHints} free hints
              </span>
            </div>
          )}
        </div>

        {/* Upcoming / Locked Future World Preview (Worlds 4–10 — zero playable levels exposed) */}
        {!activeWorld.implemented ? (
          <div
            className="rounded-2xl p-5 sm:p-6"
            style={{
              backgroundColor: isUpcoming ? '#0B1E3D' : theme.surfaceBg,
              color: isUpcoming ? '#F0F9FF' : theme.textPrimary,
              border: `1px solid ${isUpcoming ? '#0EA5E966' : theme.surfaceBorder}`,
            }}
          >
            <div className="flex flex-col items-center text-center">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: isUpcoming ? 'rgba(14, 165, 233, 0.18)' : theme.cellBg,
                  color: isUpcoming ? '#22D3EE' : theme.textSecondary,
                  border: isUpcoming ? '1px solid rgba(34, 211, 238, 0.4)' : undefined,
                }}
              >
                {isUpcoming ? <Sparkles className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
              </div>
              <h3 className="font-display mt-3 text-lg font-extrabold">
                {activeWorld.name} · Levels {activeWorld.startLevel}–{activeWorld.endLevel}
              </h3>
              <p
                className="mt-1.5 max-w-md text-xs leading-relaxed"
                style={{ color: isUpcoming ? '#CBD5E1' : theme.textSecondary }}
              >
                {activeWorld.description}
              </p>
              <p
                className="mt-2 text-[11px] font-semibold"
                style={{ color: isUpcoming ? '#22D3EE' : theme.textSecondary }}
              >
                {activeUnlock.reason}
              </p>
            </div>

            {/* Difficulty progression stages */}
            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {activeWorld.difficulty.stages.map((st) => (
                <div
                  key={st.label}
                  className="rounded-xl px-3 py-2.5 text-left"
                  style={{
                    backgroundColor: isUpcoming ? 'rgba(15, 37, 74, 0.9)' : theme.cellBg,
                    border: `1px solid ${isUpcoming ? 'rgba(34, 211, 238, 0.25)' : theme.surfaceBorder}`,
                  }}
                >
                  <div
                    className="font-mono-num text-[10px] font-semibold"
                    style={{ color: isUpcoming ? '#38BDF8' : theme.textSecondary }}
                  >
                    Levels {st.startLevel}–{st.endLevel}
                  </div>
                  <div className="mt-0.5 text-xs font-bold">{st.label}</div>
                </div>
              ))}
            </div>

            {/* Planned mechanics tags */}
            <div className="mt-4">
              <div
                className="mb-1.5 text-[10px] font-bold uppercase tracking-wider"
                style={{ color: isUpcoming ? '#94A3B8' : theme.textSecondary }}
              >
                Planned Mechanics & Board Shapes
              </div>
              <div className="flex flex-wrap gap-1.5">
                {activeWorld.mechanics.map((m) => (
                  <span
                    key={m}
                    className="rounded-lg px-2 py-1 text-[10px] font-semibold"
                    style={{
                      backgroundColor: isUpcoming ? 'rgba(14, 165, 233, 0.14)' : theme.cellBg,
                      color: isUpcoming ? '#BAE6FD' : theme.textSecondary,
                      border: `1px solid ${isUpcoming ? 'rgba(34, 211, 238, 0.24)' : theme.surfaceBorder}`,
                    }}
                  >
                    {MECHANIC_TAG_LABELS[m]}
                  </span>
                ))}
                {activeWorld.board.shapes.map((shape) => (
                  <span
                    key={shape}
                    className="rounded-lg px-2 py-1 text-[10px] font-semibold capitalize"
                    style={{
                      backgroundColor: isUpcoming ? 'rgba(255, 255, 255, 0.06)' : theme.surfaceBg,
                      color: isUpcoming ? '#E2E8F0' : theme.textSecondary,
                      border: `1px solid ${isUpcoming ? 'rgba(148, 163, 184, 0.25)' : theme.surfaceBorder}`,
                    }}
                  >
                    {shape.replace('_', ' ')}
                  </span>
                ))}
              </div>
            </div>

            {isFutureLocked && (
              <p className="mt-4 text-center text-[11px]" style={{ color: theme.textSecondary }}>
                No playable levels exist in this world yet. Complete playable Worlds 1–3 while future batches are engineered.
              </p>
            )}
          </div>
        ) : loadingWorldId === activeWorld.id ? (
          <div
            className="flex items-center justify-center rounded-2xl py-12 text-sm font-semibold"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
              color: theme.textSecondary,
            }}
          >
            Loading World {activeWorld.id}: {activeWorld.name}...
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2.5 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-8">
            {levels.map((lv) => {
              const unlocked = lv.id <= save.unlockedLevel;
              const prog = save.progress[lv.id];
              const stars = prog?.stars ?? 0;
              const isCurrent = lv.id === save.unlockedLevel && !prog?.completed;

              return (
                <button
                  key={lv.id}
                  type="button"
                  disabled={!unlocked || !lv.ready}
                  onClick={() => onSelectLevel(lv.id)}
                  className="relative flex aspect-square flex-col items-center justify-center gap-1 rounded-2xl p-2 transition-transform active:scale-95 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer"
                  style={{
                    backgroundColor: isCurrent ? theme.accentSoft : theme.surfaceBg,
                    border: `1.5px solid ${
                      isCurrent
                        ? theme.accent
                        : prog?.completed
                          ? `${theme.success}55`
                          : theme.surfaceBorder
                    }`,
                  }}
                  aria-label={`Level ${lv.id}, ${lv.size > 0 ? `${lv.size} by ${lv.size}` : ''}, ${
                    unlocked ? `${stars} stars` : 'locked'
                  }`}
                >
                  {unlocked && prog?.completed && (prog.perfectClear || prog.noHintClear) && (
                    <span
                      className="absolute right-1.5 top-1.5 flex items-center gap-0.5"
                      aria-hidden="true"
                    >
                      {prog.perfectClear && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: theme.success }}
                        />
                      )}
                      {prog.noHintClear && (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: theme.accent }}
                        />
                      )}
                    </span>
                  )}

                  {unlocked ? (
                    <>
                      <span
                        className="font-mono-num text-lg font-bold leading-none"
                        style={{ color: isCurrent ? theme.accent : theme.textPrimary }}
                      >
                        {lv.id}
                      </span>
                      <span
                        className="font-mono-num text-[10px] leading-none"
                        style={{ color: theme.textSecondary }}
                      >
                        {lv.size > 0 ? `${lv.size}×${lv.size}` : '…'}
                      </span>
                      <div className="mt-0.5 flex items-center gap-0.5">
                        {[1, 2, 3].map((n) => (
                          <Star
                            key={n}
                            className="h-2.5 w-2.5"
                            style={{
                              color: n <= stars ? theme.gold : theme.surfaceBorder,
                              fill: n <= stars ? theme.gold : 'transparent',
                            }}
                          />
                        ))}
                      </div>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" style={{ color: theme.textSecondary }} />
                      <span
                        className="font-mono-num text-[11px] font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        {lv.id}
                      </span>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};

export default LevelSelectScreen;
