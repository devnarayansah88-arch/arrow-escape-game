import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  Coins,
  Flame,
  Gift,
  History,
  Sparkles,
  Target,
  X,
} from 'lucide-react';
import {
  DAILY_ALL_COMPLETE_BONUS,
  ensureTodayChallengeState,
  generateDailyChallenges,
} from '../game/dailyChallenges';
import { getRecentTransactions } from '../game/economy';
import { DAILY_REWARDS, getTodayKey } from '../game/storage';
import { SaveData, ThemePalette } from '../game/types';

type RewardsTab = 'daily' | 'challenges' | 'history';

interface RewardsModalProps {
  theme: ThemePalette;
  save: SaveData;
  canClaimLogin: boolean;
  currentDay: number; // 1..7
  streak: number;
  initialTab?: RewardsTab;
  onClaimLogin: () => void;
  onClaimChallenge: (challengeId: string) => void;
  onClose: () => void;
}

function formatTxTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const RewardsModal: React.FC<RewardsModalProps> = ({
  theme,
  save,
  canClaimLogin,
  currentDay,
  streak,
  initialTab,
  onClaimLogin,
  onClaimChallenge,
  onClose,
}) => {
  const todayKey = getTodayKey();
  const challenges = useMemo(
    () => generateDailyChallenges(todayKey, save.unlockedLevel),
    [todayKey, save.unlockedLevel]
  );
  const challengeState = ensureTodayChallengeState(save, todayKey);
  const transactions = useMemo(() => getRecentTransactions(save, 30), [save]);

  const claimableChallenges = challenges.filter(
    (ch) =>
      !challengeState.claimedIds.includes(ch.id) &&
      (challengeState.progress[ch.id] ?? 0) >= ch.target
  );
  const allChallengesClaimed = challenges.every((ch) =>
    challengeState.claimedIds.includes(ch.id)
  );

  const defaultTab: RewardsTab =
    initialTab ?? (!canClaimLogin && claimableChallenges.length > 0 ? 'challenges' : 'daily');
  const [tab, setTab] = useState<RewardsTab>(defaultTab);

  const tabs: Array<{ id: RewardsTab; label: string; badge?: number }> = [
    { id: 'daily', label: 'Daily Login', badge: canClaimLogin ? 1 : 0 },
    { id: 'challenges', label: 'Challenges', badge: claimableChallenges.length },
    { id: 'history', label: 'History' },
  ];

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="anim-modal flex w-full max-w-md flex-col rounded-3xl p-5 shadow-2xl max-h-[90svh] [@media(max-height:500px)]:p-4"
        style={{
          backgroundColor: theme.surfaceBg,
          border: `1px solid ${theme.surfaceBorder}`,
          color: theme.textPrimary,
        }}
        role="dialog"
        aria-modal="true"
        aria-label="Rewards Center"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-2 pb-3">
          <div>
            <h2 className="font-display text-2xl font-extrabold leading-tight">
              Rewards Center
            </h2>
            <div className="mt-1 flex items-center gap-3 text-xs" style={{ color: theme.textSecondary }}>
              <span className="flex items-center gap-1 font-mono-num font-bold" style={{ color: theme.gold }}>
                <Coins className="h-3.5 w-3.5" />
                {save.coins} coins
              </span>
              <span aria-hidden="true">·</span>
              <span className="flex items-center gap-1 font-mono-num">
                <Flame className="h-3.5 w-3.5" style={{ color: theme.accent }} />
                {streak}-day streak
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl cursor-pointer"
            style={{ backgroundColor: theme.cellBg, color: theme.textSecondary }}
            aria-label="Close rewards center"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="grid grid-cols-3 gap-1.5 rounded-2xl p-1"
          style={{ backgroundColor: theme.cellBg }}
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="relative flex h-9 items-center justify-center gap-1.5 rounded-xl px-2 text-xs font-bold cursor-pointer transition-colors"
                style={{
                  backgroundColor: active ? theme.surfaceBg : 'transparent',
                  color: active ? theme.textPrimary : theme.textSecondary,
                  boxShadow: active ? '0 1px 3px rgba(0,0,0,0.1)' : 'none',
                }}
              >
                <span className="truncate">{t.label}</span>
                {t.badge && t.badge > 0 ? (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: theme.gold }}
                    aria-label={`${t.badge} ready to claim`}
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div className="mt-4 flex-1 overflow-y-auto pr-0.5">
          {tab === 'daily' && (
            <div>
              <p className="text-xs leading-snug" style={{ color: theme.textSecondary }}>
                Check in every day for increasing coin bonuses plus a free hint. Missing a day resets the cycle to Day 1.
              </p>

              <div className="mt-4 grid grid-cols-4 gap-2">
                {DAILY_REWARDS.map((amount, idx) => {
                  const day = idx + 1;
                  const isClaimed = canClaimLogin ? day < currentDay : day <= streak;
                  const isToday = canClaimLogin && day === currentDay;
                  return (
                    <div
                      key={day}
                      className={`relative flex flex-col items-center justify-center rounded-2xl p-2.5 text-center ${
                        day === 7 ? 'col-span-2' : ''
                      }`}
                      style={{
                        backgroundColor: isToday ? `${theme.gold}20` : theme.cellBg,
                        border: `1.5px solid ${
                          isToday
                            ? theme.gold
                            : isClaimed
                              ? `${theme.success}66`
                              : theme.cellBorder
                        }`,
                        opacity: isClaimed && !isToday ? 0.72 : 1,
                      }}
                    >
                      {isClaimed && !isToday && (
                        <Check
                          className="absolute right-1.5 top-1.5 h-3.5 w-3.5"
                          style={{ color: theme.success }}
                        />
                      )}
                      <span
                        className="text-[11px] font-medium"
                        style={{ color: theme.textSecondary }}
                      >
                        Day {day}
                      </span>
                      <div className="mt-1 flex items-center gap-1 font-mono-num text-sm font-bold">
                        <Coins className="h-3.5 w-3.5" style={{ color: theme.gold }} />
                        <span>{amount}</span>
                      </div>
                      {day === 7 && (
                        <span
                          className="mt-0.5 text-[10px] font-bold"
                          style={{ color: theme.gold }}
                        >
                          Grand Bonus
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={!canClaimLogin}
                onClick={onClaimLogin}
                className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl text-sm font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed active:scale-[0.98]"
                style={{
                  backgroundColor: canClaimLogin ? theme.gold : theme.surfaceBorder,
                  color: canClaimLogin ? '#FFFFFF' : theme.textSecondary,
                }}
              >
                <Gift className="h-4 w-4" />
                <span>
                  {canClaimLogin
                    ? `Claim Day ${currentDay}: +${DAILY_REWARDS[currentDay - 1] ?? 25} Coins & +1 Hint`
                    : 'Claimed Today — Come Back Tomorrow'}
                </span>
              </button>
            </div>
          )}

          {tab === 'challenges' && (
            <div className="space-y-3">
              {/* All-3 Completion Bonus Banner */}
              <div
                className="flex items-center justify-between gap-3 rounded-2xl p-3"
                style={{
                  backgroundColor: allChallengesClaimed ? `${theme.success}16` : `${theme.gold}16`,
                  border: `1px solid ${allChallengesClaimed ? `${theme.success}55` : `${theme.gold}44`}`,
                }}
              >
                <div className="flex items-center gap-2.5">
                  <Sparkles
                    className="h-4 w-4 shrink-0"
                    style={{ color: allChallengesClaimed ? theme.success : theme.gold }}
                  />
                  <div className="text-xs">
                    <div className="font-bold">Daily Trifecta Bonus</div>
                    <div style={{ color: theme.textSecondary }}>
                      {allChallengesClaimed
                        ? 'All 3 completed & bonus awarded!'
                        : `Claim all 3 today for +${DAILY_ALL_COMPLETE_BONUS} bonus coins`}
                    </div>
                  </div>
                </div>
                <span
                  className="shrink-0 font-mono-num text-xs font-extrabold"
                  style={{ color: allChallengesClaimed ? theme.success : theme.gold }}
                >
                  {challengeState.claimedIds.length}/3
                </span>
              </div>

              {challenges.map((ch) => {
                const rawProg = challengeState.progress[ch.id] ?? 0;
                const current = Math.min(ch.target, rawProg);
                const pct = Math.min(100, Math.round((current / Math.max(1, ch.target)) * 100));
                const claimed = challengeState.claimedIds.includes(ch.id);
                const ready = !claimed && current >= ch.target;

                return (
                  <div
                    key={ch.id}
                    className="rounded-2xl p-3.5"
                    style={{
                      backgroundColor: claimed
                        ? `${theme.success}10`
                        : ready
                          ? `${theme.gold}14`
                          : theme.cellBg,
                      border: `1.5px solid ${
                        claimed
                          ? `${theme.success}55`
                          : ready
                            ? theme.gold
                            : theme.cellBorder
                      }`,
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5">
                        <div
                          className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                          style={{
                            backgroundColor: claimed
                              ? `${theme.success}22`
                              : ready
                                ? `${theme.gold}24`
                                : theme.surfaceBg,
                            color: claimed
                              ? theme.success
                              : ready
                                ? theme.gold
                                : theme.accent,
                          }}
                        >
                          {claimed ? <Check className="h-4 w-4" /> : <Target className="h-4 w-4" />}
                        </div>
                        <div>
                          <div className="text-sm font-bold leading-snug">{ch.title}</div>
                          <p className="text-xs leading-snug" style={{ color: theme.textSecondary }}>
                            {ch.description}
                          </p>
                        </div>
                      </div>
                      <span
                        className="shrink-0 font-mono-num text-xs font-bold"
                        style={{ color: claimed ? theme.success : theme.gold }}
                      >
                        {claimed ? 'Claimed' : `+${ch.rewardCoins}c`}
                      </span>
                    </div>

                    <div className="mt-3 flex items-center gap-2.5">
                      <div
                        className="h-2 flex-1 overflow-hidden rounded-full"
                        style={{ backgroundColor: theme.surfaceBorder }}
                      >
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: claimed ? theme.success : ready ? theme.gold : theme.accent,
                          }}
                        />
                      </div>
                      <span
                        className="font-mono-num text-[11px] font-semibold"
                        style={{ color: theme.textSecondary }}
                      >
                        {current}/{ch.target}
                      </span>
                      {ready && (
                        <button
                          type="button"
                          onClick={() => onClaimChallenge(ch.id)}
                          className="h-8 shrink-0 rounded-xl px-3 text-xs font-bold text-white cursor-pointer active:scale-95"
                          style={{ backgroundColor: theme.gold }}
                        >
                          Claim
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}

              <p className="pt-1 text-center text-[11px]" style={{ color: theme.textSecondary }}>
                Resets automatically at midnight local time · Today: {todayKey}
              </p>
            </div>
          )}

          {tab === 'history' && (
            <div>
              {transactions.length === 0 ? (
                <div
                  className="flex flex-col items-center justify-center rounded-2xl px-6 py-10 text-center"
                  style={{ backgroundColor: theme.cellBg }}
                >
                  <History className="h-7 w-7 opacity-50" style={{ color: theme.textSecondary }} />
                  <p className="mt-2 text-sm font-semibold">No transactions yet</p>
                  <p className="mt-1 text-xs" style={{ color: theme.textSecondary }}>
                    Clear a level, claim a daily bonus, or unlock a theme to see your coin log here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {transactions.map((tx) => {
                    const isEarn = tx.type === 'earn';
                    return (
                      <div
                        key={tx.id}
                        className="flex items-center justify-between gap-3 rounded-2xl px-3 py-2.5"
                        style={{
                          backgroundColor: theme.cellBg,
                          border: `1px solid ${theme.cellBorder}`,
                        }}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl"
                            style={{
                              backgroundColor: isEarn ? `${theme.success}1C` : `${theme.danger}1C`,
                              color: isEarn ? theme.success : theme.danger,
                            }}
                          >
                            {isEarn ? (
                              <ArrowDownLeft className="h-4 w-4" />
                            ) : (
                              <ArrowUpRight className="h-4 w-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="truncate text-xs font-bold">{tx.label}</div>
                            <div
                              className="text-[10px]"
                              style={{ color: theme.textSecondary }}
                            >
                              {formatTxTime(tx.ts)}
                            </div>
                          </div>
                        </div>
                        <span
                          className="shrink-0 font-mono-num text-xs font-extrabold"
                          style={{ color: isEarn ? theme.success : theme.danger }}
                        >
                          {isEarn ? `+${tx.amount}` : `-${tx.amount}`}c
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
