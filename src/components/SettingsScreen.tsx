import React, { useState } from 'react';
import {
  ArrowLeft,
  Crosshair,
  Music,
  RotateCcw,
  Shield,
  Vibrate,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameSettings, ThemePalette } from '../game/types';

interface SettingsScreenProps {
  theme: ThemePalette;
  settings: GameSettings;
  onBack: () => void;
  onToggleSetting: (key: keyof GameSettings) => void;
  onResetProgress: () => void;
}

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  theme,
  settings,
  onBack,
  onToggleSetting,
  onResetProgress,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);

  const rows: Array<{
    key: keyof GameSettings;
    label: string;
    desc: string;
    icon: React.ReactNode;
  }> = [
    {
      key: 'sfxEnabled',
      label: 'Sound Effects',
      desc: 'Tactile taps, chimes, and blocked feedback',
      icon: settings.sfxEnabled ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />,
    },
    {
      key: 'musicEnabled',
      label: 'Background Music',
      desc: 'Gentle ambient melody synthesized offline',
      icon: <Music className="h-5 w-5" />,
    },
    {
      key: 'hapticsEnabled',
      label: 'Haptic Feedback',
      desc: 'Subtle vibration on supported Android devices',
      icon: <Vibrate className="h-5 w-5" />,
    },
    {
      key: 'showBlockGuide',
      label: 'Blocker Ray Guide',
      desc: 'Shows a dashed line to the blocking arrow',
      icon: <Crosshair className="h-5 w-5" />,
    },
    {
      key: 'zenMode',
      label: 'Zen Mode',
      desc: 'Unlimited hearts — no game over on blocked taps',
      icon: <Shield className="h-5 w-5" />,
    },
  ];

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
        <div className="mx-auto flex w-full max-w-2xl items-center justify-between gap-4 px-4 py-3">
          <button
            type="button"
            onClick={onBack}
            className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
            style={{
              backgroundColor: theme.surfaceBg,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Settings</h1>
          <div className="w-11" />
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-5 px-4 py-6 pb-safe">
        <div
          className="overflow-hidden rounded-2xl"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          {rows.map((row, idx) => {
            const on = settings[row.key];
            return (
              <button
                key={row.key}
                type="button"
                onClick={() => onToggleSetting(row.key)}
                className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left cursor-pointer transition-colors"
                style={{
                  borderTop: idx === 0 ? 'none' : `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
                    style={{
                      backgroundColor: on ? theme.accentSoft : theme.cellBg,
                      color: on ? theme.accent : theme.textSecondary,
                    }}
                  >
                    {row.icon}
                  </div>
                  <div>
                    <div className="text-sm font-semibold">{row.label}</div>
                    <div className="text-xs" style={{ color: theme.textSecondary }}>
                      {row.desc}
                    </div>
                  </div>
                </div>

                <div
                  className="relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200"
                  style={{ backgroundColor: on ? theme.accent : theme.surfaceBorder }}
                  aria-hidden="true"
                >
                  <span
                    className="absolute top-1 h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200"
                    style={{
                      transform: on ? 'translateX(24px)' : 'translateX(4px)',
                    }}
                  />
                </div>
              </button>
            );
          })}
        </div>

        {/* Reset Progress */}
        <div
          className="rounded-2xl p-4"
          style={{
            backgroundColor: theme.surfaceBg,
            border: `1px solid ${theme.surfaceBorder}`,
          }}
        >
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold">Reset Progress</div>
              <div className="text-xs" style={{ color: theme.textSecondary }}>
                Clears saved levels, stars, coins, and unlocked themes.
              </div>
            </div>
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-semibold cursor-pointer"
                style={{
                  backgroundColor: `${theme.danger}18`,
                  color: theme.danger,
                }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            ) : (
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="h-10 rounded-xl px-3 text-xs font-semibold cursor-pointer"
                  style={{
                    backgroundColor: theme.cellBg,
                    color: theme.textSecondary,
                  }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetProgress();
                  }}
                  className="h-10 rounded-xl px-3 text-xs font-bold text-white cursor-pointer"
                  style={{ backgroundColor: theme.danger }}
                >
                  Confirm
                </button>
              </div>
            )}
          </div>
        </div>

        <p className="text-center text-xs" style={{ color: theme.textSecondary }}>
          Arrow Escape – Mind Challenge · All progress saves locally on your device.
        </p>
      </main>
    </div>
  );
};

export default SettingsScreen;
