import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Clock,
  Coins,
  Heart,
  Infinity as InfinityIcon,
  Lightbulb,
  Pause,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { GameBoard } from './components/GameBoard';
import {
  AchievementsModal,
  DailyRewardModal,
  GameOverModal,
  HowToPlayModal,
  LevelCompleteModal,
  PauseModal,
} from './components/Overlays';
import { ParticleCanvas, ParticleHandle } from './components/ParticleCanvas';
import {
  LevelSelectScreen,
  MainMenuScreen,
  SettingsScreen,
  SplashScreen,
  ThemesScreen,
} from './components/Screens';
import { evaluateNewAchievements } from './game/achievements';
import { gameAudio } from './game/audio';
import { crazyGames } from './game/crazygames';
import {
  checkArrowPath,
  createTilesFromLevel,
  findBestHint,
  getLevel,
} from './game/levels';
import { getCachedLevel, loadLevel, preloadWorld } from './game/levelLoader';
import { IMPLEMENTED_LEVELS, getWorldForLevel } from './game/worlds';
import {
  canClaimDaily,
  createDefaultSave,
  getNextDailyRewardInfo,
  getTodayKey,
  loadSave,
  persistSave,
} from './game/storage';
import { getThemeById } from './game/themes';
import {
  ArrowTile,
  CompletionResult,
  GameOverlay,
  GameSettings,
  SaveData,
  Screen,
  UndoSnapshot,
} from './game/types';

const MAX_HEARTS = 3;
const HINT_COST = 25;
const REVIVE_COST = 50;
const REWARDED_COIN_BONUS = 25;
const MIDGAME_LEVEL_INTERVAL = 3;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>('SPLASH');
  const [settingsReturnTo, setSettingsReturnTo] = useState<'MENU' | 'GAME'>('MENU');
  const [overlay, setOverlay] = useState<GameOverlay>('NONE');
  const [showDailyModal, setShowDailyModal] = useState(false);
  const [showHowToModal, setShowHowToModal] = useState(false);
  const [showAchievementsModal, setShowAchievementsModal] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<0 | 1 | 2>(0);
  const [toast, setToast] = useState<string | null>(null);

  // Active level state
  const [levelId, setLevelId] = useState<number>(1);
  const [attemptKey, setAttemptKey] = useState<number>(0);
  const [tiles, setTiles] = useState<ArrowTile[]>(() => createTilesFromLevel(getLevel(1)));
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [mistakes, setMistakes] = useState<number>(0);
  const [maxHearts, setMaxHearts] = useState<number>(MAX_HEARTS);
  const [hintsUsed, setHintsUsed] = useState<number>(0);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [combo, setCombo] = useState<number>(0);
  const [hintTileId, setHintTileId] = useState<number | null>(null);
  const [blockedEffect, setBlockedEffect] = useState<{
    tileId: number;
    blockerId: number;
    fromR: number;
    fromC: number;
    toR: number;
    toC: number;
  } | null>(null);
  const [completionResult, setCompletionResult] = useState<CompletionResult | null>(null);

  // PWA install prompt
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);

  // CrazyGames SDK state
  const [platformMuted, setPlatformMuted] = useState<boolean>(() => crazyGames.isPlatformMuted());
  const [adBusy, setAdBusy] = useState<boolean>(false);
  const [levelBonusClaimed, setLevelBonusClaimed] = useState<boolean>(false);

  const particlesRef = useRef<ParticleHandle | null>(null);
  const blockedTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const completeTimerRef = useRef<number | null>(null);
  const gameOverTimerRef = useRef<number | null>(null);
  const exitTimersRef = useRef<number[]>([]);
  const completedLockRef = useRef<boolean>(false);
  const exitingIdsRef = useRef<Set<number>>(new Set());

  const [worldLoadTick, setWorldLoadTick] = useState(0);
  const theme = useMemo(() => getThemeById(save.activeThemeId), [save.activeThemeId]);
  const level = useMemo(() => {
    void worldLoadTick;
    return getCachedLevel(levelId) ?? getLevel(1);
  }, [levelId, worldLoadTick]);
  const remainingCount = useMemo(
    () => tiles.filter((t) => !t.removed).length,
    [tiles]
  );

  // Persist save changes
  useEffect(() => {
    persistSave(save);
  }, [save]);

  // Configure audio engine whenever settings change
  useEffect(() => {
    gameAudio.configure({
      sfxEnabled: save.settings.sfxEnabled,
      musicEnabled: save.settings.musicEnabled,
      hapticsEnabled: save.settings.hapticsEnabled,
    });
  }, [save.settings.sfxEnabled, save.settings.musicEnabled, save.settings.hapticsEnabled]);

  // Platform muteAudio (CrazyGames) and active ads take strict priority over user settings
  useEffect(() => {
    gameAudio.setForceMuted(platformMuted || adBusy);
  }, [platformMuted, adBusy]);

  // Initialize CrazyGames HTML5 SDK v3 safely (no-op if outside portal or disabled)
  useEffect(() => {
    let active = true;
    crazyGames.loadingStart();
    const unsubscribeMute = crazyGames.subscribeMuteAudio((muted) => {
      if (active) setPlatformMuted(muted);
    });
    crazyGames.init().catch(() => {});
    return () => {
      active = false;
      unsubscribeMute();
      crazyGames.gameplayStop();
      crazyGames.dispose();
    };
  }, []);

  // Stop initial loading once splash transitions into interactive menu/game
  useEffect(() => {
    if (screen !== 'SPLASH') {
      crazyGames.loadingStop();
    }
  }, [screen]);

  // Track exact active gameplay start/stop events for CrazyGames
  useEffect(() => {
    const isPlaying =
      screen === 'GAME' &&
      overlay === 'NONE' &&
      !adBusy &&
      !showDailyModal &&
      !showHowToModal &&
      !showAchievementsModal;
    if (isPlaying) {
      crazyGames.gameplayStart();
    } else {
      crazyGames.gameplayStop();
    }
  }, [screen, overlay, adBusy, showDailyModal, showHowToModal, showAchievementsModal]);

  // Sync mobile status bar theme color
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme.canvasBg);
    }
    document.body.style.backgroundColor = theme.canvasBg;
  }, [theme.canvasBg]);

  // Splash auto-transition
  useEffect(() => {
    if (screen !== 'SPLASH') return;
    const t = window.setTimeout(() => setScreen('MENU'), 1400);
    return () => window.clearTimeout(t);
  }, [screen]);

  // PWA install prompt listeners
  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(standalone);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, []);

  // Active gameplay timer (pauses automatically on pause, modals, hidden tab, or ads)
  useEffect(() => {
    if (
      screen !== 'GAME' ||
      overlay !== 'NONE' ||
      adBusy ||
      showDailyModal ||
      showHowToModal ||
      showAchievementsModal
    ) {
      return;
    }
    const interval = window.setInterval(() => {
      if (!document.hidden) {
        setElapsedSec((prev) => prev + 1);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [screen, overlay, adBusy, showDailyModal, showHowToModal, showAchievementsModal]);

  const clearPendingLevelTimers = useCallback(() => {
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
    if (gameOverTimerRef.current !== null) {
      window.clearTimeout(gameOverTimerRef.current);
      gameOverTimerRef.current = null;
    }
    if (blockedTimerRef.current !== null) {
      window.clearTimeout(blockedTimerRef.current);
      blockedTimerRef.current = null;
    }
    if (exitTimersRef.current.length > 0) {
      exitTimersRef.current.forEach((id) => window.clearTimeout(id));
      exitTimersRef.current = [];
    }
  }, []);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      clearPendingLevelTimers();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      gameAudio.stopMusic();
    };
  }, [clearPendingLevelTimers]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  // Retroactively unlock achievements for players upgrading from an earlier save
  useEffect(() => {
    const newlyEarned = evaluateNewAchievements(save);
    if (newlyEarned.length === 0) return;
    setSave((prev) => {
      const pending = evaluateNewAchievements(prev);
      if (pending.length === 0) return prev;
      return {
        ...prev,
        achievements: Array.from(
          new Set([...(prev.achievements ?? []), ...pending.map((a) => a.id)])
        ),
      };
    });
    // Only run once on mount to silently migrate legacy saves without inflating coins
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startLevel = useCallback(
    (targetId: number, forceTutorial = false) => {
      clearPendingLevelTimers();
      gameAudio.unlock();
      gameAudio.playUi();
      const clamped = Math.max(1, Math.min(IMPLEMENTED_LEVELS, targetId));

      // Quietly prefetch World 3 when approaching end of World 2
      if (clamped >= 98 && clamped <= 100) {
        preloadWorld(3).catch(() => {});
      }

      const applyLevel = (def: ReturnType<typeof getLevel>) => {
        const freshTiles = createTilesFromLevel(def);
        completedLockRef.current = false;
        exitingIdsRef.current = new Set();
        setLevelId(clamped);
        setAttemptKey((k) => k + 1);
        setTiles(freshTiles);
        setExitingIds(new Set());
        setUndoStack([]);
        setMoves(0);
        setMistakes(0);
        setMaxHearts(MAX_HEARTS);
        setHintsUsed(0);
        setElapsedSec(0);
        setCombo(0);
        setBlockedEffect(null);
        setCompletionResult(null);
        setLevelBonusClaimed(false);
        setOverlay('NONE');

        // Interactive 2-step starter guide on Level 1 when tutorial hasn't been seen (or replayed)
        if (clamped === 1 && (forceTutorial || !save.tutorialSeen)) {
          const starterTile =
            freshTiles.find((t) => t.r === 0 && t.c === 2) ?? findBestHint(freshTiles, def.size);
          setHintTileId(starterTile ? starterTile.id : null);
          setTutorialStep(0);
        } else {
          setHintTileId(null);
          setTutorialStep(2);
        }

        setScreen('GAME');
      };

      const cached = getCachedLevel(clamped);
      if (cached) {
        applyLevel(cached);
        return;
      }

      showToast(`Loading Level ${clamped}...`);
      loadLevel(clamped)
        .then((def) => {
          setWorldLoadTick((t) => t + 1);
          applyLevel(def);
        })
        .catch(() => {
          showToast('Could not load level. Please try again.');
        });
    },
    [clearPendingLevelTimers, save.tutorialSeen, showToast]
  );

  const handleLevelComplete = useCallback(
    (finalMoves: number, finalMistakes: number, finalTime: number, finalHints: number) => {
      if (completedLockRef.current) return;
      completedLockRef.current = true;

      gameAudio.playWin();
      particlesRef.current?.emitConfetti();

      const stars =
        finalMistakes === 0 && finalTime <= level.parTimeSec * 1.45
          ? 3
          : finalMistakes <= 1
            ? 2
            : 1;

      const timeBonus = Math.max(0, Math.round(500 - finalTime * 4));
      const perfectBonus = finalMistakes === 0 ? 300 : finalMistakes === 1 ? 150 : 0;
      const hintPenalty = finalHints * 35;
      const score = Math.max(100, level.arrowCount * 100 + timeBonus + perfectBonus - hintPenalty);

      const prevProg = save.progress[level.id];
      const isFirstClear = !prevProg?.completed;
      const isNewBest = !prevProg || score > prevProg.bestScore;
      const firstClearBonus = isFirstClear ? level.rewardCoins : 0;
      const coinsEarned = isFirstClear ? level.rewardCoins + stars * 8 : 6;

      const isPerfect = finalMistakes === 0;
      const isNoHint = finalHints === 0;
      const isFastClear = finalTime <= level.parTimeSec * 0.65;
      const prevStats = save.stats ?? {
        maxCombo: 0,
        totalArrowsCleared: 0,
        perfectLevels: 0,
        fastClears: 0,
      };
      const updatedSaveSnapshot: SaveData = {
        ...save,
        unlockedLevel: Math.min(IMPLEMENTED_LEVELS, Math.max(save.unlockedLevel, level.id + 1)),
        coins: save.coins + coinsEarned,
        progress: {
          ...save.progress,
          [level.id]: {
            stars: Math.max(prevProg?.stars ?? 0, stars),
            bestScore: Math.max(prevProg?.bestScore ?? 0, score),
            bestTimeSec:
              prevProg && prevProg.bestTimeSec > 0
                ? Math.min(prevProg.bestTimeSec, finalTime)
                : finalTime,
            completed: true,
            bestMoves:
              prevProg?.bestMoves && prevProg.bestMoves > 0
                ? Math.min(prevProg.bestMoves, finalMoves)
                : finalMoves,
            perfectClear: Boolean(prevProg?.perfectClear || isPerfect),
            noHintClear: Boolean(prevProg?.noHintClear || isNoHint),
          },
        },
        stats: {
          ...prevStats,
          perfectLevels: prevStats.perfectLevels + (isPerfect ? 1 : 0),
          fastClears: prevStats.fastClears + (isFastClear ? 1 : 0),
        },
      };
      const newAchievements = evaluateNewAchievements(updatedSaveSnapshot);
      const achievementBonusCoins = newAchievements.reduce((sum, a) => sum + a.rewardCoins, 0);
      const newAchIds = newAchievements.map((a) => a.id);

      setSave((prev) => {
        const existing = prev.progress[level.id];
        const nextBestStars = Math.max(existing?.stars ?? 0, stars);
        const nextBestScore = Math.max(existing?.bestScore ?? 0, score);
        const nextBestTime =
          existing && existing.bestTimeSec > 0
            ? Math.min(existing.bestTimeSec, finalTime)
            : finalTime;
        const ps = prev.stats ?? {
          maxCombo: 0,
          totalArrowsCleared: 0,
          perfectLevels: 0,
          fastClears: 0,
        };

        return {
          ...prev,
          unlockedLevel: Math.min(IMPLEMENTED_LEVELS, Math.max(prev.unlockedLevel, level.id + 1)),
          coins: prev.coins + coinsEarned + achievementBonusCoins,
          achievements: Array.from(new Set([...(prev.achievements ?? []), ...newAchIds])),
          progress: {
            ...prev.progress,
            [level.id]: {
              stars: nextBestStars,
              bestScore: nextBestScore,
              bestTimeSec: nextBestTime,
              completed: true,
              bestMoves:
                existing?.bestMoves && existing.bestMoves > 0
                  ? Math.min(existing.bestMoves, finalMoves)
                  : finalMoves,
              perfectClear: Boolean(existing?.perfectClear || isPerfect),
              noHintClear: Boolean(existing?.noHintClear || isNoHint),
            },
          },
          stats: {
            ...ps,
            perfectLevels: ps.perfectLevels + (isPerfect ? 1 : 0),
            fastClears: ps.fastClears + (isFastClear ? 1 : 0),
          },
        };
      });

      if (stars === 3 || level.id === IMPLEMENTED_LEVELS || newAchIds.length > 0) {
        crazyGames.happytime();
      }

      setCompletionResult({
        levelId: level.id,
        stars,
        score,
        isNewBest,
        timeSec: finalTime,
        moves: finalMoves,
        mistakes: finalMistakes,
        coinsEarned: coinsEarned + achievementBonusCoins,
        firstClearBonus,
        newAchievements: newAchIds,
        perfectClear: isPerfect,
        noHintClear: isNoHint,
      });

      if (completeTimerRef.current !== null) window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = window.setTimeout(() => {
        completeTimerRef.current = null;
        setOverlay('COMPLETE');
      }, 280);
    },
    [level, save]
  );

  const handleTileTap = useCallback(
    (tile: ArrowTile, el: HTMLElement) => {
      if (adBusy || overlay !== 'NONE' || tile.removed || exitingIdsRef.current.has(tile.id)) return;
      gameAudio.unlock();

      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;

      const check = checkArrowPath(tile, tiles, level.size);

      if (check.clear) {
        const nextMoves = moves + 1;
        const nextCombo = combo + 1;
        gameAudio.playClear(combo);
        particlesRef.current?.emitExit(cx, cy, tile.dir, theme.arrows[tile.dir].fill);

        // Save undo snapshot of currently removed tiles before removing this one
        const prevRemoved = tiles.filter((t) => t.removed).map((t) => t.id);
        setUndoStack((prev) => [
          ...prev.slice(-30),
          { removedIds: prevRemoved, moves, mistakes },
        ]);

        setMoves(nextMoves);
        setCombo(nextCombo);
        setBlockedEffect(null);

        // Update live stats & check combo achievement without delaying gameplay
        const unlocksComboAch =
          nextCombo >= 6 && !(save.achievements ?? []).includes('combo_chain');
        setSave((prev) => {
          const ps = prev.stats ?? {
            maxCombo: 0,
            totalArrowsCleared: 0,
            perfectLevels: 0,
            fastClears: 0,
          };
          const nextMaxCombo = Math.max(ps.maxCombo, nextCombo);
          const nextTotalCleared = ps.totalArrowsCleared + 1;
          const shouldGrant =
            nextCombo >= 6 && !(prev.achievements ?? []).includes('combo_chain');
          return {
            ...prev,
            coins: shouldGrant ? prev.coins + 25 : prev.coins,
            achievements: shouldGrant
              ? [...(prev.achievements ?? []), 'combo_chain']
              : prev.achievements,
            stats: {
              ...ps,
              maxCombo: nextMaxCombo,
              totalArrowsCleared: nextTotalCleared,
            },
          };
        });
        if (unlocksComboAch) {
          showToast('Achievement: Flow State (+25 coins)');
          crazyGames.happytime();
        }

        // Mark exiting for smooth GPU animation
        const nextExiting = new Set(exitingIdsRef.current);
        nextExiting.add(tile.id);
        exitingIdsRef.current = nextExiting;
        setExitingIds(new Set(nextExiting));

        const updatedTiles = tiles.map((t) =>
          t.id === tile.id ? { ...t, removed: true } : t
        );
        setTiles(updatedTiles);

        // Advance interactive 2-step tutorial on Level 1
        if (level.id === 1 && tutorialStep < 2) {
          if (tutorialStep === 0) {
            const unlockedTarget =
              updatedTiles.find((t) => !t.removed && t.r === 1 && t.c === 2) ??
              findBestHint(updatedTiles, level.size);
            setTutorialStep(1);
            setHintTileId(unlockedTarget ? unlockedTarget.id : null);
          } else {
            setTutorialStep(2);
            setHintTileId(null);
            if (!save.tutorialSeen) {
              setSave((prev) => ({ ...prev, tutorialSeen: true }));
            }
          }
        } else if (hintTileId === tile.id) {
          setHintTileId(null);
        }

        const exitTimer = window.setTimeout(() => {
          const copy = new Set(exitingIdsRef.current);
          copy.delete(tile.id);
          exitingIdsRef.current = copy;
          setExitingIds(new Set(copy));
          exitTimersRef.current = exitTimersRef.current.filter((id) => id !== exitTimer);
        }, 250);
        exitTimersRef.current.push(exitTimer);

        const leftAfter = updatedTiles.filter((t) => !t.removed).length;
        if (leftAfter === 0) {
          handleLevelComplete(nextMoves, mistakes, elapsedSec, hintsUsed);
        }
      } else {
        // Blocked tap feedback
        gameAudio.playBlocked();
        particlesRef.current?.emitBlocked(cx, cy, theme.danger);
        setCombo(0);

        const blocker = check.blocker;
        if (blocker) {
          setBlockedEffect({
            tileId: tile.id,
            blockerId: blocker.id,
            fromR: tile.r,
            fromC: tile.c,
            toR: blocker.r,
            toC: blocker.c,
          });
          if (blockedTimerRef.current !== null) window.clearTimeout(blockedTimerRef.current);
          blockedTimerRef.current = window.setTimeout(() => setBlockedEffect(null), 520);
        }

        const nextMistakes = mistakes + 1;
        setMistakes(nextMistakes);
        if (!save.settings.zenMode && nextMistakes >= maxHearts) {
          if (gameOverTimerRef.current !== null) window.clearTimeout(gameOverTimerRef.current);
          gameOverTimerRef.current = window.setTimeout(() => {
            gameOverTimerRef.current = null;
            gameAudio.playLose();
            setOverlay('GAME_OVER');
          }, 260);
        }
      }
    },
    [
      overlay,
      tiles,
      level.size,
      level.id,
      moves,
      combo,
      mistakes,
      elapsedSec,
      hintsUsed,
      hintTileId,
      tutorialStep,
      maxHearts,
      theme.arrows,
      theme.danger,
      save.achievements,
      save.tutorialSeen,
      save.settings.zenMode,
      adBusy,
      showToast,
      handleLevelComplete,
    ]
  );

  const handleUndo = useCallback(() => {
    if (adBusy || overlay !== 'NONE' || undoStack.length === 0) return;
    gameAudio.unlock();
    gameAudio.playUndo();
    const last = undoStack[undoStack.length - 1];
    const removedSet = new Set(last.removedIds);
    setTiles((prev) => prev.map((t) => ({ ...t, removed: removedSet.has(t.id) })));
    setUndoStack((prev) => prev.slice(0, -1));
    setMoves(last.moves);
    setHintTileId(null);
    setBlockedEffect(null);
    setCombo(0);
  }, [adBusy, overlay, undoStack]);

  const handleHint = useCallback(() => {
    if (adBusy || overlay !== 'NONE') return;
    gameAudio.unlock();
    const best = findBestHint(tiles, level.size);
    if (!best) return;

    if (hintTileId === best.id) {
      showToast('Tap the highlighted arrow');
      return;
    }

    if (save.freeHints > 0) {
      setSave((prev) => ({ ...prev, freeHints: Math.max(0, prev.freeHints - 1) }));
      setHintTileId(best.id);
      setHintsUsed((h) => h + 1);
      gameAudio.playHint();
      return;
    }

    if (save.coins >= HINT_COST) {
      setSave((prev) => ({ ...prev, coins: prev.coins - HINT_COST }));
      setHintTileId(best.id);
      setHintsUsed((h) => h + 1);
      gameAudio.playHint();
      showToast(`Hint used (-${HINT_COST} coins)`);
    } else {
      gameAudio.playBlocked();
      showToast(`Need ${HINT_COST} coins for a hint`);
    }
  }, [adBusy, overlay, tiles, level.size, hintTileId, save.freeHints, save.coins, showToast]);

  const handleRevive = useCallback(() => {
    if (save.coins < REVIVE_COST) {
      showToast(`Need ${REVIVE_COST} coins`);
      return;
    }
    gameAudio.playCoin();
    setSave((prev) => ({ ...prev, coins: prev.coins - REVIVE_COST }));
    setMaxHearts((h) => h + 1);
    setOverlay('NONE');
    showToast('+1 heart added');
  }, [save.coins, showToast]);

  const handleClaimDaily = useCallback(() => {
    if (!canClaimDaily(save)) return;
    const reward = getNextDailyRewardInfo(save);
    gameAudio.playCoin();
    particlesRef.current?.emitConfetti();
    setSave((prev) => ({
      ...prev,
      coins: prev.coins + reward.coins,
      freeHints: prev.freeHints + 1,
      lastDailyClaimDate: getTodayKey(),
      dailyStreak: reward.streak,
    }));
    showToast(`Claimed +${reward.coins} coins & +1 free hint!`);
    setShowDailyModal(false);
  }, [save, showToast]);

  const handleToggleSetting = useCallback((key: keyof GameSettings) => {
    gameAudio.unlock();
    setSave((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        [key]: !prev.settings[key],
      },
    }));
    gameAudio.playUi();
  }, []);

  const handleResetProgress = useCallback(() => {
    const fresh = createDefaultSave();
    setSave(fresh);
    persistSave(fresh);
    showToast('Progress reset');
  }, [showToast]);

  const handleInstall = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === 'accepted') {
      setIsInstalled(true);
    }
    setInstallPrompt(null);
  }, [installPrompt]);

  const handleNextLevelWithAd = useCallback(async () => {
    const nextId = Math.min(IMPLEMENTED_LEVELS, level.id + 1);
    const shouldTryMidgame =
      level.id >= 2 && level.id % MIDGAME_LEVEL_INTERVAL === 0 && crazyGames.isAdSupported();

    if (!shouldTryMidgame) {
      startLevel(nextId);
      return;
    }

    await crazyGames.requestAd('midgame', {
      onStart: () => setAdBusy(true),
      onEnd: () => {
        setAdBusy(false);
        startLevel(nextId);
      },
    });
  }, [level.id, startLevel]);

  const handleRewardedBonusCoins = useCallback(async () => {
    if (adBusy || levelBonusClaimed) return;
    const result = await crazyGames.requestAd('rewarded', {
      onStart: () => setAdBusy(true),
      onEnd: () => setAdBusy(false),
    });
    if (result === 'finished') {
      gameAudio.playCoin();
      particlesRef.current?.emitConfetti();
      setSave((prev) => ({ ...prev, coins: prev.coins + REWARDED_COIN_BONUS }));
      setLevelBonusClaimed(true);
      showToast(`+${REWARDED_COIN_BONUS} bonus coins earned!`);
    } else {
      showToast('Ad unavailable right now. Please try again later.');
    }
  }, [adBusy, levelBonusClaimed, showToast]);

  const handleRewardedRevive = useCallback(async () => {
    if (adBusy) return;
    const result = await crazyGames.requestAd('rewarded', {
      onStart: () => setAdBusy(true),
      onEnd: () => setAdBusy(false),
    });
    if (result === 'finished') {
      gameAudio.playCoin();
      setMaxHearts((h) => h + 1);
      setOverlay('NONE');
      showToast('+1 heart added!');
    } else {
      showToast('Ad unavailable right now. Please try again later.');
    }
  }, [adBusy, showToast]);

  const handleRewardedHint = useCallback(async () => {
    if (adBusy) return;
    const result = await crazyGames.requestAd('rewarded', {
      onStart: () => setAdBusy(true),
      onEnd: () => setAdBusy(false),
    });
    if (result === 'finished') {
      gameAudio.playHint();
      setSave((prev) => ({ ...prev, freeHints: prev.freeHints + 1 }));
      showToast('+1 free hint earned!');
    } else {
      showToast('Ad unavailable right now. Please try again later.');
    }
  }, [adBusy, showToast]);

  // Keyboard shortcuts for desktop comfort
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (adBusy || screen !== 'GAME') return;
      if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
        if (overlay === 'NONE') setOverlay('PAUSED');
        else if (overlay === 'PAUSED') setOverlay('NONE');
      } else if ((e.key === 'z' || e.key === 'Z') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handleUndo();
      } else if (e.key === 'u' || e.key === 'U') {
        handleUndo();
      } else if (e.key === 'h' || e.key === 'H') {
        handleHint();
      } else if (e.key === 'r' || e.key === 'R') {
        if (overlay === 'NONE' || overlay === 'PAUSED') startLevel(levelId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adBusy, screen, overlay, levelId, handleUndo, handleHint, startLevel]);

  const dailyReady = canClaimDaily(save);
  const dailyInfo = getNextDailyRewardInfo(save);
  const heartsLeft = Math.max(0, maxHearts - mistakes);
  const bestForCurrentLevel = save.progress[level.id]?.bestScore ?? 0;

  return (
    <div
      className="relative h-full w-full overflow-y-auto overflow-x-hidden"
      style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
    >
      <ParticleCanvas ref={particlesRef} />

      {screen === 'SPLASH' && (
        <SplashScreen
          theme={theme}
          onSkip={() => {
            gameAudio.unlock();
            setScreen('MENU');
          }}
        />
      )}

      {screen === 'MENU' && (
        <MainMenuScreen
          theme={theme}
          save={save}
          onPlay={(id) => startLevel(id)}
          onOpenLevels={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setScreen('LEVELS');
          }}
          onOpenThemes={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setScreen('THEMES');
          }}
          onOpenSettings={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setSettingsReturnTo('MENU');
            setScreen('SETTINGS');
          }}
          onOpenDaily={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setShowDailyModal(true);
          }}
          onOpenHowTo={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setShowHowToModal(true);
          }}
          onOpenAchievements={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setShowAchievementsModal(true);
          }}
          canInstall={!isInstalled && installPrompt !== null}
          onInstall={handleInstall}
        />
      )}

      {screen === 'LEVELS' && (
        <LevelSelectScreen
          theme={theme}
          save={save}
          onBack={() => {
            gameAudio.playUi();
            setScreen('MENU');
          }}
          onSelectLevel={(id) => startLevel(id)}
        />
      )}

      {screen === 'THEMES' && (
        <ThemesScreen
          theme={theme}
          save={save}
          onBack={() => {
            gameAudio.playUi();
            setScreen('MENU');
          }}
          onSelectTheme={(id) => {
            gameAudio.playUi();
            setSave((prev) => ({ ...prev, activeThemeId: id }));
            showToast('Theme equipped');
          }}
          onBuyTheme={(id, cost) => {
            if (save.coins < cost) {
              gameAudio.playBlocked();
              showToast(`Need ${cost} coins`);
              return;
            }
            gameAudio.playCoin();
            const nextUnlockedThemes = Array.from(new Set([...save.unlockedThemes, id]));
            const unlocksStyleAch =
              nextUnlockedThemes.length >= 2 &&
              !(save.achievements ?? []).includes('theme_collector');
            setSave((prev) => ({
              ...prev,
              coins: prev.coins - cost + (unlocksStyleAch ? 25 : 0),
              unlockedThemes: nextUnlockedThemes,
              activeThemeId: id,
              achievements: unlocksStyleAch
                ? [...(prev.achievements ?? []), 'theme_collector']
                : prev.achievements,
            }));
            if (unlocksStyleAch) {
              crazyGames.happytime();
              showToast('Theme unlocked! + Achievement (+25 coins)');
            } else {
              showToast('Theme unlocked & equipped!');
            }
          }}
        />
      )}

      {screen === 'SETTINGS' && (
        <SettingsScreen
          theme={theme}
          settings={save.settings}
          onBack={() => {
            gameAudio.playUi();
            if (settingsReturnTo === 'GAME') {
              setScreen('GAME');
              setOverlay('PAUSED');
            } else {
              setScreen('MENU');
            }
          }}
          onToggleSetting={handleToggleSetting}
          onResetProgress={handleResetProgress}
        />
      )}

      {screen === 'GAME' && (
        <div
          className="anim-screen flex min-h-full w-full flex-col justify-between"
          style={{ backgroundColor: theme.canvasBg, color: theme.textPrimary }}
        >
          {/* Top Compact HUD */}
          <header className="pt-safe mx-auto w-full max-w-2xl px-4 py-3 [@media(max-height:500px)]:py-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  clearPendingLevelTimers();
                  gameAudio.playUi();
                  setScreen('LEVELS');
                  setOverlay('NONE');
                }}
                aria-label="Back to level select"
                className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <ArrowLeft className="h-5 w-5" />
              </button>

              <div className="text-center">
                <div className="flex items-center justify-center gap-1.5">
                  <span className="font-display text-lg font-extrabold leading-none">
                    Level {level.id}
                  </span>
                </div>
                <p
                  className="mt-1 font-mono-num text-[11px] font-medium leading-none"
                  style={{ color: theme.textSecondary }}
                >
                  {level.id > 100 ? `World ${getWorldForLevel(level.id).id} · ` : ''}
                  {level.tierLabel} · {level.size}×{level.size}
                  {bestForCurrentLevel > 0 ? ` · Best ${bestForCurrentLevel}` : ''}
                </p>
              </div>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playUi();
                  setOverlay('PAUSED');
                }}
                aria-label="Pause game"
                className="flex h-11 w-11 items-center justify-center rounded-xl cursor-pointer transition-transform active:scale-95"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <Pause className="h-5 w-5" />
              </button>
            </div>

            {/* Compact Status Strip */}
            <div
              className="mt-3 flex items-center justify-between rounded-2xl px-4 py-2.5 text-xs font-semibold [@media(max-height:500px)]:mt-1.5 [@media(max-height:500px)]:py-1.5"
              style={{
                backgroundColor: theme.surfaceBg,
                border: `1px solid ${theme.surfaceBorder}`,
              }}
            >
              {/* Hearts or Zen */}
              <div className="flex items-center gap-1" aria-label={save.settings.zenMode ? 'Zen mode' : `${heartsLeft} hearts left`}>
                {save.settings.zenMode ? (
                  <span className="flex items-center gap-1" style={{ color: theme.accent }}>
                    <InfinityIcon className="h-4 w-4" />
                    <span>Zen</span>
                  </span>
                ) : (
                  Array.from({ length: maxHearts }).map((_, idx) => (
                    <Heart
                      key={idx}
                      className="h-4 w-4 transition-transform duration-150"
                      style={{
                        color: idx < heartsLeft ? theme.danger : theme.surfaceBorder,
                        fill: idx < heartsLeft ? theme.danger : 'transparent',
                        transform: idx < heartsLeft ? 'scale(1)' : 'scale(0.85)',
                      }}
                    />
                  ))
                )}
              </div>

              <div className="flex items-center gap-1.5 font-mono-num" style={{ color: theme.textPrimary }}>
                <Clock className="h-3.5 w-3.5" style={{ color: theme.textSecondary }} />
                <span>{formatTime(elapsedSec)}</span>
              </div>

              <div className="font-mono-num" style={{ color: theme.textSecondary }}>
                <span style={{ color: theme.textPrimary }}>{moves}</span> moves
              </div>

              <div className="font-mono-num" style={{ color: theme.textSecondary }}>
                <span style={{ color: theme.textPrimary }}>{remainingCount}</span> left
              </div>
            </div>
          </header>

          {/* Center Interactive Game Board */}
          <main className="relative flex flex-1 flex-col items-center justify-center px-3 py-2">
            {combo >= 3 && overlay === 'NONE' && (
              <div
                key={combo}
                className="anim-combo pointer-events-none fixed left-1/2 top-24 z-30 rounded-full px-3 py-1 font-mono-num text-xs font-extrabold shadow-sm [@media(max-height:500px)]:top-16"
                style={{
                  backgroundColor: theme.surfaceBg,
                  color: theme.gold,
                  border: `1px solid ${theme.gold}66`,
                }}
                aria-live="polite"
              >
                {combo}× Combo!
              </div>
            )}

            <GameBoard
              size={level.size}
              tiles={tiles}
              theme={theme}
              exitingIds={exitingIds}
              blockedEffect={blockedEffect}
              hintTileId={hintTileId}
              showBlockGuide={save.settings.showBlockGuide}
              onTileTap={handleTileTap}
              levelKey={`${level.id}-${attemptKey}`}
            />

            {/* Interactive 2-Step Tutorial Strip (Level 1 only until complete or dismissed) */}
            {level.id === 1 && tutorialStep < 2 && (
              <div
                className="mt-4 flex max-w-sm items-center justify-between gap-3 rounded-2xl px-4 py-2.5 text-left text-xs font-medium [@media(max-height:500px)]:mt-2 [@media(max-height:500px)]:py-1.5"
                style={{
                  backgroundColor: theme.accentSoft,
                  color: theme.accent,
                }}
              >
                <span>
                  {tutorialStep === 0
                    ? 'Step 1/2: Tap the glowing arrow — its path to the edge is clear!'
                    : 'Step 2/2: Great! That unblocked a new path. Tap the glowing arrow next.'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTutorialStep(2);
                    setHintTileId(null);
                    setSave((prev) => ({ ...prev, tutorialSeen: true }));
                  }}
                  className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer"
                  style={{ backgroundColor: theme.accent, color: theme.accentText }}
                >
                  Got it
                </button>
              </div>
            )}
          </main>

          {/* Bottom Thumb-Zone Control Dock */}
          <footer className="pb-safe mx-auto w-full max-w-md px-4 pt-2 [@media(max-height:500px)]:pt-1 [@media(max-height:500px)]:pb-1.5">
            <div className="grid grid-cols-5 gap-2">
              <button
                type="button"
                disabled={undoStack.length === 0 || overlay !== 'NONE' || adBusy}
                onClick={handleUndo}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <Undo2 className="h-5 w-5" />
                <span>Undo</span>
              </button>

              <button
                type="button"
                onClick={handleHint}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${hintTileId ? theme.gold : theme.surfaceBorder}`,
                }}
              >
                <Lightbulb
                  className="h-5 w-5"
                  style={{ color: save.freeHints > 0 || hintTileId ? theme.gold : theme.textPrimary }}
                />
                <span className="font-mono-num">
                  {save.freeHints > 0 ? `Hint (${save.freeHints})` : `${HINT_COST}c`}
                </span>
              </button>

              <button
                type="button"
                onClick={() => startLevel(level.id)}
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
                onClick={() => {
                  if (platformMuted) {
                    showToast('Audio muted by platform setting');
                  } else {
                    handleToggleSetting('sfxEnabled');
                  }
                }}
                aria-label={platformMuted ? 'Audio muted by platform' : save.settings.sfxEnabled ? 'Mute sound' : 'Unmute sound'}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                {save.settings.sfxEnabled && !platformMuted ? (
                  <Volume2 className="h-5 w-5" />
                ) : (
                  <VolumeX className="h-5 w-5" style={{ color: theme.textSecondary }} />
                )}
                <span>{platformMuted ? 'Muted*' : save.settings.sfxEnabled ? 'Sound' : 'Muted'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.playUi();
                  setOverlay('PAUSED');
                }}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                <Coins className="h-4 w-4" style={{ color: theme.gold }} />
                <span className="font-mono-num">{save.coins}</span>
              </button>
            </div>
          </footer>
        </div>
      )}

      {/* Overlays */}
      {overlay === 'PAUSED' && (
        <PauseModal
          theme={theme}
          levelId={level.id}
          adBusy={adBusy}
          onWatchAdForHint={handleRewardedHint}
          onResume={() => {
            gameAudio.playUi();
            setOverlay('NONE');
          }}
          onRestart={() => startLevel(level.id)}
          onOpenSettings={() => {
            gameAudio.playUi();
            setSettingsReturnTo('GAME');
            setOverlay('NONE');
            setScreen('SETTINGS');
          }}
          onHome={() => {
            gameAudio.playUi();
            setOverlay('NONE');
            setScreen('MENU');
          }}
        />
      )}

      {overlay === 'COMPLETE' && completionResult && (
        <LevelCompleteModal
          theme={theme}
          result={completionResult}
          hasNext={level.id < IMPLEMENTED_LEVELS}
          adBusy={adBusy}
          bonusClaimed={levelBonusClaimed}
          onWatchAdBonus={handleRewardedBonusCoins}
          onNext={handleNextLevelWithAd}
          onReplay={() => startLevel(level.id)}
          onLevels={() => {
            gameAudio.playUi();
            setOverlay('NONE');
            setScreen('LEVELS');
          }}
        />
      )}

      {overlay === 'GAME_OVER' && (
        <GameOverModal
          theme={theme}
          coins={save.coins}
          reviveCost={REVIVE_COST}
          adBusy={adBusy}
          onWatchAdRevive={handleRewardedRevive}
          onRetry={() => startLevel(level.id)}
          onRevive={handleRevive}
          onLevels={() => {
            gameAudio.playUi();
            setOverlay('NONE');
            setScreen('LEVELS');
          }}
        />
      )}

      {showDailyModal && (
        <DailyRewardModal
          theme={theme}
          canClaim={dailyReady}
          currentDay={dailyInfo.day}
          streak={save.dailyStreak}
          onClaim={handleClaimDaily}
          onClose={() => setShowDailyModal(false)}
        />
      )}

      {showHowToModal && (
        <HowToPlayModal
          theme={theme}
          onReplayTutorial={() => {
            setShowHowToModal(false);
            startLevel(1, true);
          }}
          onClose={() => setShowHowToModal(false)}
        />
      )}

      {showAchievementsModal && (
        <AchievementsModal
          theme={theme}
          save={save}
          onClose={() => setShowAchievementsModal(false)}
        />
      )}

      {/* Blocking overlay while an ad is actively playing/loading */}
      {adBusy && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/55 backdrop-blur-xs"
          aria-live="polite"
          role="dialog"
          aria-modal="true"
          aria-label="Advertisement in progress"
        >
          <div
            className="rounded-2xl px-5 py-3 text-sm font-semibold shadow-xl"
            style={{
              backgroundColor: theme.surfaceBg,
              color: theme.textPrimary,
              border: `1px solid ${theme.surfaceBorder}`,
            }}
          >
            Loading advertisement...
          </div>
        </div>
      )}

      {/* Lightweight Toast */}
      {toast && (
        <div
          className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-semibold shadow-lg"
          style={{
            backgroundColor: theme.isDark ? '#F1F5F9' : '#132033',
            color: theme.isDark ? '#0D1726' : '#FFFFFF',
          }}
          role="status"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
