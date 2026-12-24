import React, { useState } from 'react';
import { ArrowLeft, Check, Coins, Trophy } from 'lucide-react';
import { isExpensivePurchase } from '../game/economy';
import { ARROW_SKINS, getSkinById, THEMES } from '../game/themes';
import { ArrowSkinDef, Direction, SaveData, ThemePalette } from '../game/types';
import { ArrowGlyph } from './ArrowGlyph';

interface ThemesScreenProps {
  theme: ThemePalette;
  save: SaveData;
  onBack: () => void;
  onSelectTheme: (themeId: string) => void;
  onBuyTheme: (themeId: string, cost: number) => void;
  onSelectSkin: (skinId: string) => void;
  onBuySkin: (skinId: string, cost: number) => void;
  onUnlockByAchievement: (kind: 'theme' | 'skin', itemId: string, name: string) => void;
}

type PendingPurchase = {
  kind: 'theme' | 'skin';
  id: string;
  name: string;
  cost: number;
};

export const ThemesScreen: React.FC<ThemesScreenProps> = ({
  theme,
  save,
  onBack,
  onSelectTheme,
  onBuyTheme,
  onSelectSkin,
  onBuySkin,
  onUnlockByAchievement,
}) => {
  const [tab, setTab] = useState<'themes' | 'skins'>('themes');
  const [pendingPurchase, setPendingPurchase] = useState<PendingPurchase | null>(null);
  const sampleDirs: Direction[] = [
    Direction.Up,
    Direction.Right,
    Direction.Left,
    Direction.Down,
  ];
  const activeSkinId = save.activeSkinId ?? 'classic';
  const activeSkin = getSkinById(activeSkinId);
  const ownedSkins = save.unlockedSkins ?? ['classic'];
  const earnedAch = new Set(save.achievements ?? []);

  const requestPurchase = (item: PendingPurchase) => {
    if (isExpensivePurchase(item.cost)) {
      setPendingPurchase(item);
      return;
    }
    if (item.kind === 'theme') onBuyTheme(item.id, item.cost);
    else onBuySkin(item.id, item.cost);
  };

  const confirmPurchase = () => {
    if (!pendingPurchase) return;
    if (pendingPurchase.kind === 'theme') {
      onBuyTheme(pendingPurchase.id, pendingPurchase.cost);
    } else {
      onBuySkin(pendingPurchase.id, pendingPurchase.cost);
    }
    setPendingPurchase(null);
  };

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
        <div className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back to main menu"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Themes & Skins</h1>
          <div className="flex items-center gap-1.5 font-mono-num text-sm font-semibold">
            <Coins className="h-4 w-4" style={{ color: theme.gold }} />
            <span>{save.coins}</span>
          </div>
        </div>

        {/* Themes / Skins Tab Switcher */}
        <div className="mx-auto w-full max-w-5xl px-4 pb-3">
          <div
            className="grid grid-cols-2 gap-1.5 rounded-2xl p-1 sm:max-w-sm"
            style={{ backgroundColor: theme.surfaceBg, border: `1px solid ${theme.surfaceBorder}` }}
          >
            <button
              type="button"
              onClick={() => setTab('themes')}
              className="h-9 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: tab === 'themes' ? theme.accent : 'transparent',
                color: tab === 'themes' ? theme.accentText : theme.textSecondary,
              }}
            >
              Themes ({save.unlockedThemes.length}/{THEMES.length})
            </button>
            <button
              type="button"
              onClick={() => setTab('skins')}
              className="h-9 rounded-xl text-xs font-bold cursor-pointer transition-colors"
              style={{
                backgroundColor: tab === 'skins' ? theme.accent : 'transparent',
                color: tab === 'skins' ? theme.accentText : theme.textSecondary,
              }}
            >
              Arrow Skins ({ownedSkins.length}/{ARROW_SKINS.length})
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 pb-safe">
        {tab === 'themes' ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {THEMES.map((t) => {
              const unlocked = save.unlockedThemes.includes(t.id);
              const equipped = save.activeThemeId === t.id;
              const canAfford = save.coins >= t.cost;
              const achUnlocked = Boolean(
                t.unlockAchievementId && earnedAch.has(t.unlockAchievementId)
              );

              return (
                <div
                  key={t.id}
                  className="flex flex-col gap-3.5 rounded-2xl p-4"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    border: `1.5px solid ${equipped ? theme.accent : theme.surfaceBorder}`,
                  }}
                >
                  {/* Live Mini Preview (shows theme + active skin) */}
                  <div
                    className="flex items-center justify-between rounded-xl p-4"
                    style={{
                      backgroundColor: t.canvasBg,
                      border: `1px solid ${t.boardBorder}`,
                    }}
                  >
                    <div
                      className="grid grid-cols-2 gap-1.5 rounded-xl p-2"
                      style={{
                        backgroundColor: t.boardBg,
                        border: `1px solid ${t.boardBorder}`,
                      }}
                    >
                      {sampleDirs.map((d, i) => (
                        <div
                          key={i}
                          className="flex h-9 w-9 items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: t.arrows[d].fill,
                            boxShadow: activeSkin.glowColor
                              ? `0 2px 0 0 ${t.arrows[d].shade}, 0 0 6px ${activeSkin.glowColor}44`
                              : `0 2px 0 0 ${t.arrows[d].shade}`,
                          }}
                        >
                          <ArrowGlyph
                            dir={d}
                            color={t.arrows[d].icon}
                            size="62%"
                            skinId={activeSkinId}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="text-right">
                      <div className="font-display text-sm font-bold" style={{ color: t.textPrimary }}>
                        {t.name}
                      </div>
                      <div className="text-xs" style={{ color: t.textSecondary }}>
                        {t.isDark ? 'Dark board' : 'Light board'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-display text-base font-bold">{t.name}</div>
                      <div className="text-xs" style={{ color: theme.textSecondary }}>
                        {t.description}
                      </div>
                      {!unlocked && t.unlockLabel && (
                        <div
                          className="mt-1 flex items-center gap-1 text-[11px] font-semibold"
                          style={{ color: achUnlocked ? theme.success : theme.gold }}
                        >
                          <Trophy className="h-3 w-3 shrink-0" />
                          <span>{achUnlocked ? 'Trophy earned — free claim!' : t.unlockLabel}</span>
                        </div>
                      )}
                      {!unlocked && !achUnlocked && !canAfford && (
                        <div
                          className="mt-0.5 text-[11px] font-medium"
                          style={{ color: theme.danger }}
                        >
                          Need {t.cost - save.coins} more coins
                        </div>
                      )}
                    </div>

                    {equipped ? (
                      <span
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                        style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                      >
                        <Check className="h-4 w-4" />
                        Active
                      </span>
                    ) : unlocked ? (
                      <button
                        type="button"
                        onClick={() => onSelectTheme(t.id)}
                        className="h-10 shrink-0 rounded-xl px-4 text-xs font-bold cursor-pointer transition-transform active:scale-95"
                        style={{
                          backgroundColor: theme.accent,
                          color: theme.accentText,
                        }}
                      >
                        Equip
                      </button>
                    ) : achUnlocked ? (
                      <button
                        type="button"
                        onClick={() => onUnlockByAchievement('theme', t.id, t.name)}
                        className="h-10 shrink-0 rounded-xl px-3.5 text-xs font-bold text-white cursor-pointer transition-transform active:scale-95"
                        style={{ backgroundColor: theme.success }}
                      >
                        Claim Free
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() =>
                          requestPurchase({ kind: 'theme', id: t.id, name: t.name, cost: t.cost })
                        }
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 font-mono-num text-xs font-bold cursor-pointer transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                        style={{
                          backgroundColor: canAfford ? theme.gold : theme.surfaceBorder,
                          color: canAfford ? '#FFFFFF' : theme.textSecondary,
                        }}
                      >
                        <Coins className="h-3.5 w-3.5" />
                        {t.cost}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {ARROW_SKINS.map((s: ArrowSkinDef) => {
              const unlocked = ownedSkins.includes(s.id);
              const equipped = activeSkinId === s.id;
              const canAfford = save.coins >= s.cost;
              const achUnlocked = Boolean(
                s.unlockAchievementId && earnedAch.has(s.unlockAchievementId)
              );

              return (
                <div
                  key={s.id}
                  className="flex flex-col gap-3.5 rounded-2xl p-4"
                  style={{
                    backgroundColor: theme.surfaceBg,
                    border: `1.5px solid ${equipped ? theme.accent : theme.surfaceBorder}`,
                  }}
                >
                  {/* Live Skin Preview on active theme */}
                  <div
                    className="flex items-center justify-between rounded-xl p-4"
                    style={{
                      backgroundColor: theme.canvasBg,
                      border: `1px solid ${theme.boardBorder}`,
                    }}
                  >
                    <div
                      className="grid grid-cols-2 gap-1.5 rounded-xl p-2"
                      style={{
                        backgroundColor: theme.boardBg,
                        border: `1px solid ${theme.boardBorder}`,
                      }}
                    >
                      {sampleDirs.map((d, i) => (
                        <div
                          key={i}
                          className="flex h-10 w-10 items-center justify-center rounded-lg"
                          style={{
                            backgroundColor: theme.arrows[d].fill,
                            boxShadow: s.glowColor
                              ? `0 2px 0 0 ${theme.arrows[d].shade}, 0 0 8px ${s.glowColor}55`
                              : `0 2px 0 0 ${theme.arrows[d].shade}`,
                          }}
                        >
                          <ArrowGlyph
                            dir={d}
                            color={theme.arrows[d].icon}
                            size="66%"
                            skinId={s.id}
                          />
                        </div>
                      ))}
                    </div>
                    <div className="text-right">
                      <div className="font-display text-sm font-bold">{s.name}</div>
                      <div className="text-xs" style={{ color: theme.textSecondary }}>
                        {s.glowColor ? 'Glow finish' : 'Classic finish'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-display text-base font-bold">{s.name}</div>
                      <div className="text-xs" style={{ color: theme.textSecondary }}>
                        {s.description}
                      </div>
                      {!unlocked && s.unlockLabel && (
                        <div
                          className="mt-1 flex items-center gap-1 text-[11px] font-semibold"
                          style={{ color: achUnlocked ? theme.success : theme.gold }}
                        >
                          <Trophy className="h-3 w-3 shrink-0" />
                          <span>{achUnlocked ? 'Trophy earned — free claim!' : s.unlockLabel}</span>
                        </div>
                      )}
                      {!unlocked && !achUnlocked && !canAfford && (
                        <div
                          className="mt-0.5 text-[11px] font-medium"
                          style={{ color: theme.danger }}
                        >
                          Need {s.cost - save.coins} more coins
                        </div>
                      )}
                    </div>

                    {equipped ? (
                      s.id === 'classic' ? (
                        <span
                          className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold"
                          style={{ backgroundColor: theme.accentSoft, color: theme.accent }}
                        >
                          <Check className="h-4 w-4" />
                          Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onSelectSkin('classic')}
                          className="flex h-10 shrink-0 items-center gap-1 rounded-xl px-3 text-xs font-bold cursor-pointer active:scale-95"
                          style={{
                            backgroundColor: theme.accentSoft,
                            color: theme.accent,
                            border: `1px solid ${theme.accent}44`,
                          }}
                          title="Unequip and return to Classic Arrow"
                        >
                          <Check className="h-3.5 w-3.5" />
                          Unequip
                        </button>
                      )
                    ) : unlocked ? (
                      <button
                        type="button"
                        onClick={() => onSelectSkin(s.id)}
                        className="h-10 shrink-0 rounded-xl px-4 text-xs font-bold cursor-pointer transition-transform active:scale-95"
                        style={{
                          backgroundColor: theme.accent,
                          color: theme.accentText,
                        }}
                      >
                        Equip
                      </button>
                    ) : achUnlocked ? (
                      <button
                        type="button"
                        onClick={() => onUnlockByAchievement('skin', s.id, s.name)}
                        className="h-10 shrink-0 rounded-xl px-3.5 text-xs font-bold text-white cursor-pointer transition-transform active:scale-95"
                        style={{ backgroundColor: theme.success }}
                      >
                        Claim Free
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!canAfford}
                        onClick={() =>
                          requestPurchase({ kind: 'skin', id: s.id, name: s.name, cost: s.cost })
                        }
                        className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-3.5 font-mono-num text-xs font-bold cursor-pointer transition-transform active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed"
                        style={{
                          backgroundColor: canAfford ? theme.gold : theme.surfaceBorder,
                          color: canAfford ? '#FFFFFF' : theme.textSecondary,
                        }}
                      >
                        <Coins className="h-3.5 w-3.5" />
                        {s.cost}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Confirmation dialog for expensive purchases (>= 250 coins) */}
      {pendingPurchase && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPendingPurchase(null);
          }}
        >
          <div
            className="anim-modal w-full max-w-xs rounded-3xl p-6 text-center shadow-2xl"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
              color: theme.textPrimary,
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Confirm purchase"
          >
            <div
              className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
              style={{ backgroundColor: `${theme.gold}22`, color: theme.gold }}
            >
              <Coins className="h-6 w-6" />
            </div>
            <h2 className="font-display mt-3 text-xl font-extrabold">Confirm Unlock</h2>
            <p className="mt-1.5 text-sm" style={{ color: theme.textSecondary }}>
              Unlock <strong>{pendingPurchase.name}</strong> for{' '}
              <span className="font-mono-num font-bold" style={{ color: theme.gold }}>
                {pendingPurchase.cost} coins
              </span>
              ?
            </p>
            <p className="mt-1 font-mono-num text-xs" style={{ color: theme.textSecondary }}>
              Balance after: {Math.max(0, save.coins - pendingPurchase.cost)} coins
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPendingPurchase(null)}
                className="h-11 rounded-xl text-sm font-semibold cursor-pointer"
                style={{
                  backgroundColor: theme.cellBg,
                  color: theme.textSecondary,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmPurchase}
                className="h-11 rounded-xl text-sm font-bold text-white cursor-pointer active:scale-[0.98]"
                style={{ backgroundColor: theme.gold }}
              >
                Unlock
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default ThemesScreen;
