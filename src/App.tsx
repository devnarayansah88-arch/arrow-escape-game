import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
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
import { GameTimer } from './components/GameTimer';
import { ParticleCanvas, ParticleHandle } from './components/ParticleCanvas';
import { MainMenuScreen, SplashScreen } from './components/SplashAndMenu';
import {
  applyAchievementsAtomic,
  computeLevelCompletion,
  evaluateNewAchievements,
} from './game/achievements';
import { gameAudio } from './game/audio';
import { checkArrowPath, createTilesFromLevel, findBestHint } from './game/boardRules';
import { crazyGames } from './game/crazygames';
import { claimDailyChallenge, claimDailyLogin } from './game/dailyChallenges';
import {
  earnCoins,
  HINT_COST,
  purchaseCosmetic,
  REVIVE_COST,
  REWARDED_COIN_BONUS,
  spendCoins,
} from './game/economy';
import { getCachedLevel, loadLevel, preloadLevelChunk, preloadWorld } from './game/levelLoader';
import { IMPLEMENTED_LEVELS, getWorldForLevel } from './game/worlds';
import {
  canClaimDaily,
  createDefaultSave,
  getNextDailyRewardInfo,
  loadSave,
  persistSave,
} from './game/storage';
import { getSkinById, getThemeById, getThemeConfettiPalette } from './game/themes';
import {
  ArrowTile,
  CompletionResult,
  GameOverlay,
  GameSettings,
  LevelDef,
  SaveData,
  Screen,
  UndoSnapshot,
} from './game/types';

// Lazy-loaded non-boot screens, board, and modals (shared Overlays chunk loads on demand)
const GameBoard = lazy(() => import('./components/GameBoard'));
const LevelSelectScreen = lazy(() => import('./components/LevelSelectScreen'));
const ThemesScreen = lazy(() => import('./components/ThemesScreen'));
const SettingsScreen = lazy(() => import('./components/SettingsScreen'));
const RewardsModal = lazy(() =>
  import('./components/RewardsModal').then((m) => ({ default: m.RewardsModal }))
);
const PauseModal = lazy(() =>
  import('./components/Overlays').then((m) => ({ default: m.PauseModal }))
);
const LevelCompleteModal = lazy(() =>
  import('./components/Overlays').then((m) => ({ default: m.LevelCompleteModal }))
);
const GameOverModal = lazy(() =>
  import('./components/Overlays').then((m) => ({ default: m.GameOverModal }))
);
const HowToPlayModal = lazy(() =>
  import('./components/Overlays').then((m) => ({ default: m.HowToPlayModal }))
);
const AchievementsModal = lazy(() =>
  import('./components/Overlays').then((m) => ({ default: m.AchievementsModal }))
);
const ModesHubScreen = lazy(() => import('./components/modes/ModesHubScreen'));
const ModeGameShell = lazy(() => import('./components/modes/ModeGameShell'));
const TimeAttackShell = lazy(() => import('./components/modes/TimeAttackShell'));
const SurvivalShell = lazy(() => import('./components/modes/SurvivalShell'));
const BossChallengeShell = lazy(() => import('./components/modes/BossChallengeShell'));

const MAX_HEARTS = 3;
const MIDGAME_LEVEL_INTERVAL = 3;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const ScreenFallback: React.FC<{ bg: string; color: string }> = ({ bg, color }) => (
  <div
    className="flex min-h-full w-full items-center justify-center p-6 text-xs font-semibold"
    style={{ backgroundColor: bg, color }}
    aria-busy="true"
  >
    <span className="opacity-70">Loading...</span>
  </div>
);

export default function App() {
  const [save, setSave] = useState<SaveData>(() => loadSave());
  const [screen, setScreen] = useState<Screen>('SPLASH');
  const [settingsReturnTo, setSettingsReturnTo] = useState<'MENU' | 'GAME'>('MENU');
  const [overlay, setOverlay] = useState<GameOverlay>('NONE');
  const [showDailyModal, setShowDailyModal] = useState(false);
  const [showHowToModal, setShowHowToModal] = useState(false);
  const [showAchievementsModal, setShowAchievementsModal] = useState(false);
  const [modesStageIndex, setModesStageIndex] = useState<number | null>(null);
  const [modesSubView, setModesSubView] = useState<'root' | 'limited_moves' | 'time_attack' | 'boss_challenge'>('root');
  const [activeTimeAttackTier, setActiveTimeAttackTier] = useState<'easy' | 'normal' | 'hard' | null>(null);
  const [activeSurvival, setActiveSurvival] = useState(false);
  const [activeBossId, setActiveBossId] = useState<'guardian' | 'trickster' | 'overlord' | null>(null);
  const [modesGameplayActive, setModesGameplayActive] = useState(false);
  const [tutorialStep, setTutorialStep] = useState<0 | 1 | 2>(0);
  const [toast, setToast] = useState<string | null>(null);
  const [coinPop, setCoinPop] = useState<{ key: number; delta: number } | null>(null);

  // Active level state (loaded lazily on demand — zero prototype data required at boot)
  const [levelId, setLevelId] = useState<number>(1);
  const [activeLevel, setActiveLevel] = useState<LevelDef | null>(null);
  const [attemptKey, setAttemptKey] = useState<number>(0);
  const [tiles, setTiles] = useState<ArrowTile[]>([]);
  const [exitingIds, setExitingIds] = useState<Set<number>>(() => new Set());
  const [undoStack, setUndoStack] = useState<UndoSnapshot[]>([]);
  const [moves, setMoves] = useState<number>(0);
  const [mistakes, setMistakes] = useState<number>(0);
  const [maxHearts, setMaxHearts] = useState<number>(MAX_HEARTS);
  const [hintsUsed, setHintsUsed] = useState<number>(0);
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
  const [adsAvailable, setAdsAvailable] = useState<boolean>(() => crazyGames.isAdSupported());
  const [levelBonusClaimed, setLevelBonusClaimed] = useState<boolean>(false);

  const particlesRef = useRef<ParticleHandle | null>(null);
  const blockedTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const coinPopTimerRef = useRef<number | null>(null);
  const completeTimerRef = useRef<number | null>(null);
  const gameOverTimerRef = useRef<number | null>(null);
  const exitTimersRef = useRef<number[]>([]);
  const completedLockRef = useRef<boolean>(false);
  const exitingIdsRef = useRef<Set<number>>(new Set());
  const preMuteRef = useRef<{ sfxEnabled: boolean; musicEnabled: boolean }>({
    sfxEnabled: true,
    musicEnabled: false,
  });
  const [isPageVisible, setIsPageVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );
  const saveRef = useRef<SaveData>(save);
  saveRef.current = save;
  const modeBackHandlerRef = useRef<(() => boolean) | null>(null);
  const comboAchGrantedRef = useRef<boolean>(
    (save.achievements ?? []).includes('combo_chain')
  );
  if ((save.achievements ?? []).includes('combo_chain')) {
    comboAchGrantedRef.current = true;
  }

  const elapsedRef = useRef<number>(0);
  const theme = useMemo(() => getThemeById(save.activeThemeId), [save.activeThemeId]);
  const activeSkin = useMemo(() => getSkinById(save.activeSkinId), [save.activeSkinId]);
  const level = activeLevel;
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
    crazyGames
      .init()
      .then(() => {
        if (active) setAdsAvailable(crazyGames.isAdSupported());
      })
      .catch(() => {});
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

  // Track visibilitychange / pagehide so audio & CrazyGames gameplay pause cleanly
  useEffect(() => {
    gameAudio.attachLifecycleListeners();
    const onVisibility = () => {
      setIsPageVisible(!document.hidden);
    };
    const onPageHide = () => {
      setIsPageVisible(false);
      crazyGames.gameplayStop();
    };
    const onPageShow = () => {
      setIsPageVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      gameAudio.detachLifecycleListeners();
    };
  }, []);

  const isGameplayActive =
    isPageVisible &&
    !adBusy &&
    !showDailyModal &&
    !showHowToModal &&
    !showAchievementsModal &&
    ((screen === 'GAME' && overlay === 'NONE') ||
      (screen === 'MODES' &&
        (modesStageIndex !== null ||
          activeTimeAttackTier !== null ||
          activeSurvival ||
          activeBossId !== null) &&
        modesGameplayActive));

  // Track exact active gameplay start/stop events for CrazyGames (deduplicated by bridge)
  useEffect(() => {
    if (isGameplayActive) {
      crazyGames.gameplayStart();
    } else {
      crazyGames.gameplayStop();
    }
  }, [isGameplayActive]);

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

  // Quietly prefetch the continue-level chunk and GameBoard once on the Main Menu
  useEffect(() => {
    if (screen !== 'MENU') return;
    const targetId = Math.max(1, Math.min(IMPLEMENTED_LEVELS, saveRef.current.unlockedLevel));
    const t = window.setTimeout(() => {
      preloadLevelChunk(targetId).catch(() => {});
      void import('./components/GameBoard');
    }, 150);
    return () => window.clearTimeout(t);
  }, [screen]);

  const cancelGameOverTimer = useCallback(() => {
    if (gameOverTimerRef.current !== null) {
      window.clearTimeout(gameOverTimerRef.current);
      gameOverTimerRef.current = null;
    }
  }, []);

  const clearPendingLevelTimers = useCallback(() => {
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
    cancelGameOverTimer();
    if (blockedTimerRef.current !== null) {
      window.clearTimeout(blockedTimerRef.current);
      blockedTimerRef.current = null;
    }
    if (exitTimersRef.current.length > 0) {
      exitTimersRef.current.forEach((id) => window.clearTimeout(id));
      exitTimersRef.current = [];
    }
  }, [cancelGameOverTimer]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      clearPendingLevelTimers();
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
      if (coinPopTimerRef.current !== null) window.clearTimeout(coinPopTimerRef.current);
      gameAudio.stopMusic();
    };
  }, [clearPendingLevelTimers]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const showCoinPop = useCallback((delta: number) => {
    if (delta === 0) return;
    setCoinPop({ key: Date.now() + Math.random(), delta });
    if (coinPopTimerRef.current !== null) window.clearTimeout(coinPopTimerRef.current);
    coinPopTimerRef.current = window.setTimeout(() => setCoinPop(null), 980);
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

      const applyLevel = (def: LevelDef) => {
        const freshTiles = createTilesFromLevel(def);
        completedLockRef.current = false;
        exitingIdsRef.current = new Set();
        elapsedRef.current = 0;
        setLevelId(clamped);
        setActiveLevel(def);
        setAttemptKey((k) => k + 1);
        setTiles(freshTiles);
        setExitingIds(new Set());
        setUndoStack([]);
        setMoves(0);
        setMistakes(0);
        setMaxHearts(MAX_HEARTS);
        setHintsUsed(0);
        setCombo(0);
        setBlockedEffect(null);
        setCompletionResult(null);
        setLevelBonusClaimed(false);
        setOverlay('NONE');

        // Interactive 2-step starter guide on Level 1 when tutorial hasn't been seen (or replayed)
        if (clamped === 1 && (forceTutorial || !save.tutorialSeen)) {
          const starterTile = findBestHint(freshTiles, def.size);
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
      if (!level || completedLockRef.current) return;
      completedLockRef.current = true;
      cancelGameOverTimer();

      gameAudio.playWin();
      particlesRef.current?.emitConfetti(getThemeConfettiPalette(theme));

      const computed = computeLevelCompletion(saveRef.current, level, {
        finalMoves,
        finalMistakes,
        finalTime,
        finalHints,
        maxLevelId: IMPLEMENTED_LEVELS,
      });

      saveRef.current = computed.nextSave;
      setSave(computed.nextSave);
      showCoinPop(computed.coinsEarned);

      if (
        computed.stars === 3 ||
        level.id === IMPLEMENTED_LEVELS ||
        computed.newAchievements.length > 0
      ) {
        crazyGames.happytime();
      }

      setCompletionResult({
        levelId: level.id,
        stars: computed.stars,
        score: computed.score,
        isNewBest: computed.isNewBest,
        timeSec: finalTime,
        moves: finalMoves,
        mistakes: finalMistakes,
        coinsEarned: computed.coinsEarned,
        firstClearBonus: computed.firstClearBonus,
        threeStarBonus: computed.threeStarBonus,
        newAchievements: computed.newAchievements,
        perfectClear: computed.perfectClear,
        noHintClear: computed.noHintClear,
      });

      if (completeTimerRef.current !== null) window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = window.setTimeout(() => {
        completeTimerRef.current = null;
        setOverlay('COMPLETE');
      }, 280);
    },
    [cancelGameOverTimer, level, theme, showCoinPop]
  );

  // Live snapshot ref so handleTileTap keeps a permanently stable identity for React.memo(ArrowCell)
  const tapContextRef = useRef({
    adBusy,
    overlay,
    tiles,
    level,
    moves,
    combo,
    mistakes,
    hintsUsed,
    hintTileId,
    tutorialStep,
    maxHearts,
    theme,
    zenMode: save.settings.zenMode,
    tutorialSeen: save.tutorialSeen,
    showToast,
    showCoinPop,
    handleLevelComplete,
    cancelGameOverTimer,
  });
  tapContextRef.current = {
    adBusy,
    overlay,
    tiles,
    level,
    moves,
    combo,
    mistakes,
    hintsUsed,
    hintTileId,
    tutorialStep,
    maxHearts,
    theme,
    zenMode: save.settings.zenMode,
    tutorialSeen: save.tutorialSeen,
    showToast,
    showCoinPop,
    handleLevelComplete,
    cancelGameOverTimer,
  };

  const handleTileTap = useCallback((tile: ArrowTile, el: HTMLElement) => {
    const ctx = tapContextRef.current;
    if (
      !ctx.level ||
      ctx.adBusy ||
      ctx.overlay !== 'NONE' ||
      completedLockRef.current ||
      tile.removed ||
      exitingIdsRef.current.has(tile.id)
    ) {
      return;
    }
    gameAudio.unlock();

    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;

    const check = checkArrowPath(tile, ctx.tiles, ctx.level.size);

    if (check.clear) {
      const nextMoves = ctx.moves + 1;
      const nextCombo = ctx.combo + 1;
      gameAudio.playClear(ctx.combo);
      particlesRef.current?.emitExit(cx, cy, tile.dir, ctx.theme.arrows[tile.dir].fill);

      // Save undo snapshot of currently removed tiles before removing this one
      const prevRemoved = ctx.tiles.filter((t) => t.removed).map((t) => t.id);
      setUndoStack((prev) => [
        ...prev.slice(-30),
        { removedIds: prevRemoved, moves: ctx.moves, mistakes: ctx.mistakes },
      ]);

      setMoves(nextMoves);
      setCombo(nextCombo);
      setBlockedEffect(null);
      tapContextRef.current.moves = nextMoves;
      tapContextRef.current.combo = nextCombo;

      // Update live stats & check combo achievement atomically via saveRef to prevent duplicate awards
      const prevSave = saveRef.current;
      const ps = prevSave.stats ?? {
        maxCombo: 0,
        totalArrowsCleared: 0,
        perfectLevels: 0,
        fastClears: 0,
      };
      const alreadyHasCombo =
        comboAchGrantedRef.current || (prevSave.achievements ?? []).includes('combo_chain');
      const shouldGrantCombo = nextCombo >= 6 && !alreadyHasCombo;
      let nextSave: SaveData = {
        ...prevSave,
        stats: {
          ...ps,
          maxCombo: Math.max(ps.maxCombo, nextCombo),
          totalArrowsCleared: ps.totalArrowsCleared + 1,
        },
      };
      let grantedComboCoins = 0;
      if (shouldGrantCombo) {
        comboAchGrantedRef.current = true;
        const earnRes = earnCoins(nextSave, {
          amount: 25,
          source: 'achievement',
          label: 'Trophy: Flow State',
          idempotencyKey: 'ach:combo_chain',
        });
        if (earnRes.ok) {
          nextSave = earnRes.nextSave;
          grantedComboCoins = earnRes.amount;
        }
        nextSave = {
          ...nextSave,
          achievements: Array.from(new Set([...(nextSave.achievements ?? []), 'combo_chain'])),
        };
      }
      saveRef.current = nextSave;
      setSave(nextSave);
      if (shouldGrantCombo) {
        ctx.showCoinPop(grantedComboCoins);
        ctx.showToast('Achievement: Flow State (+25 coins)');
        crazyGames.happytime();
      }

      // Mark exiting for smooth GPU animation
      const nextExiting = new Set(exitingIdsRef.current);
      nextExiting.add(tile.id);
      exitingIdsRef.current = nextExiting;
      setExitingIds(new Set(nextExiting));

      const updatedTiles = ctx.tiles.map((t) =>
        t.id === tile.id ? { ...t, removed: true } : t
      );
      tapContextRef.current.tiles = updatedTiles;
      setTiles(updatedTiles);

      // Advance interactive 2-step tutorial on Level 1
      if (ctx.level.id === 1 && ctx.tutorialStep < 2) {
        if (ctx.tutorialStep === 0) {
          const unlockedTarget = findBestHint(updatedTiles, ctx.level.size);
          setTutorialStep(1);
          setHintTileId(unlockedTarget ? unlockedTarget.id : null);
        } else {
          setTutorialStep(2);
          setHintTileId(null);
          if (!ctx.tutorialSeen) {
            const tutSave = { ...saveRef.current, tutorialSeen: true };
            saveRef.current = tutSave;
            setSave(tutSave);
          }
        }
      } else if (ctx.hintTileId === tile.id) {
        setHintTileId(null);
      }

      const exitTimer = window.setTimeout(() => {
        const copy = new Set(exitingIdsRef.current);
        copy.delete(tile.id);
        exitingIdsRef.current = copy;
        setExitingIds(new Set(copy));
        exitTimersRef.current = exitTimersRef.current.filter((id) => id !== exitTimer);
      }, 380);
      exitTimersRef.current.push(exitTimer);

      const leftAfter = updatedTiles.filter((t) => !t.removed).length;
      if (leftAfter === 0) {
        ctx.handleLevelComplete(nextMoves, ctx.mistakes, elapsedRef.current, ctx.hintsUsed);
      }
    } else {
      // Blocked tap feedback
      gameAudio.playBlocked();
      particlesRef.current?.emitBlocked(cx, cy, ctx.theme.danger);
      setCombo(0);
      tapContextRef.current.combo = 0;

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

      const nextMistakes = ctx.mistakes + 1;
      tapContextRef.current.mistakes = nextMistakes;
      setMistakes(nextMistakes);
      if (!ctx.zenMode && nextMistakes >= ctx.maxHearts) {
        ctx.cancelGameOverTimer();
        gameOverTimerRef.current = window.setTimeout(() => {
          gameOverTimerRef.current = null;
          const live = tapContextRef.current;
          if (completedLockRef.current || live.zenMode || live.mistakes < live.maxHearts) {
            return;
          }
          gameAudio.playLose();
          setOverlay('GAME_OVER');
        }, 260);
      }
    }
  }, []);

  const handleUndo = useCallback(() => {
    if (adBusy || overlay !== 'NONE' || undoStack.length === 0) return;
    cancelGameOverTimer();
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
  }, [adBusy, overlay, undoStack, cancelGameOverTimer]);

  const handleHint = useCallback(() => {
    if (!level || adBusy || overlay !== 'NONE') return;
    gameAudio.unlock();
    const best = findBestHint(tiles, level.size);
    if (!best) return;

    if (hintTileId === best.id) {
      showToast('Tap the highlighted arrow');
      return;
    }

    if (saveRef.current.freeHints > 0) {
      const nextSave: SaveData = {
        ...saveRef.current,
        freeHints: Math.max(0, saveRef.current.freeHints - 1),
      };
      saveRef.current = nextSave;
      setSave(nextSave);
      setHintTileId(best.id);
      setHintsUsed((h) => h + 1);
      gameAudio.playHint();
      return;
    }

    const spendRes = spendCoins(saveRef.current, {
      amount: HINT_COST,
      source: 'hint',
      label: `Hint (Level ${level.id})`,
    });
    if (spendRes.ok) {
      saveRef.current = spendRes.nextSave;
      setSave(spendRes.nextSave);
      setHintTileId(best.id);
      setHintsUsed((h) => h + 1);
      gameAudio.playHint();
      showCoinPop(-HINT_COST);
      showToast(`Hint used (-${HINT_COST} coins)`);
    } else {
      gameAudio.playBlocked();
      showToast(`Insufficient coins — need ${HINT_COST}c for a hint`);
    }
  }, [adBusy, overlay, tiles, level, hintTileId, showToast, showCoinPop]);

  const handleRevive = useCallback(() => {
    if (!level) return;
    const spendRes = spendCoins(saveRef.current, {
      amount: REVIVE_COST,
      source: 'revive',
      label: `Revive +1 Heart (Level ${level.id})`,
    });
    if (!spendRes.ok) {
      gameAudio.playBlocked();
      showToast(`Insufficient coins — need ${REVIVE_COST}c`);
      return;
    }
    cancelGameOverTimer();
    gameAudio.playCoin();
    saveRef.current = spendRes.nextSave;
    setSave(spendRes.nextSave);
    setMaxHearts((h) => h + 1);
    setOverlay('NONE');
    showCoinPop(-REVIVE_COST);
    showToast('+1 heart added');
  }, [level, showToast, showCoinPop, cancelGameOverTimer]);

  const handleClaimDaily = useCallback(() => {
    const res = claimDailyLogin(saveRef.current);
    if (!res.ok) {
      if (res.reason === 'clock_tamper') {
        showToast('Device clock changed — wait until next calendar day.');
      } else {
        showToast('Already claimed today. Come back tomorrow!');
      }
      return;
    }
    const achRes = applyAchievementsAtomic(res.nextSave);
    saveRef.current = achRes.nextSave;
    setSave(achRes.nextSave);
    gameAudio.playCoin();
    particlesRef.current?.emitConfetti(getThemeConfettiPalette(theme));
    const totalCoins = res.coinsEarned + achRes.bonusCoins;
    showCoinPop(totalCoins);
    if (achRes.newAchievements.length > 0) {
      crazyGames.happytime();
      showToast(
        `Day ${res.streak}: +${res.coinsEarned}c & Trophy +${achRes.bonusCoins}c!`
      );
    } else {
      showToast(`Day ${res.streak} claimed: +${res.coinsEarned}c & +1 free hint!`);
    }
  }, [theme, showToast, showCoinPop]);

  const handleClaimChallenge = useCallback(
    (challengeId: string) => {
      const res = claimDailyChallenge(saveRef.current, challengeId);
      if (!res.ok) {
        showToast('Challenge not ready to claim.');
        return;
      }
      const achRes = applyAchievementsAtomic(res.nextSave);
      saveRef.current = achRes.nextSave;
      setSave(achRes.nextSave);
      gameAudio.playCoin();
      particlesRef.current?.emitConfetti(getThemeConfettiPalette(theme));
      const totalCoins = res.coinsEarned + achRes.bonusCoins;
      showCoinPop(totalCoins);
      if (achRes.newAchievements.length > 0 || res.allBonusEarned > 0) {
        crazyGames.happytime();
      }
      if (res.allBonusEarned > 0) {
        showToast(`All 3 complete! +${totalCoins} coins (includes +${res.allBonusEarned}c bonus)`);
      } else if (achRes.newAchievements.length > 0) {
        showToast(`Challenge claimed (+${res.coinsEarned}c) + Trophy (+${achRes.bonusCoins}c)!`);
      } else {
        showToast(`Challenge claimed: +${res.coinsEarned} coins!`);
      }
    },
    [theme, showToast, showCoinPop]
  );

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
    comboAchGrantedRef.current = false;
    saveRef.current = fresh;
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
    if (!level) return;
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
        setAdsAvailable(crazyGames.isAdSupported());
        startLevel(nextId);
      },
    });
  }, [level, startLevel]);

  const handleRewardedBonusCoins = useCallback(async () => {
    if (adBusy || levelBonusClaimed) return;
    const result = await crazyGames.requestAd('rewarded', {
      onStart: () => setAdBusy(true),
      onEnd: () => {
        setAdBusy(false);
        setAdsAvailable(crazyGames.isAdSupported());
      },
    });
    if (result === 'finished') {
      gameAudio.playCoin();
      particlesRef.current?.emitConfetti(getThemeConfettiPalette(theme));
      const earnRes = earnCoins(saveRef.current, {
        amount: REWARDED_COIN_BONUS,
        source: 'rewarded_ad',
        label: 'Rewarded Video Bonus',
      });
      const achRes = applyAchievementsAtomic(earnRes.nextSave);
      saveRef.current = achRes.nextSave;
      setSave(achRes.nextSave);
      setLevelBonusClaimed(true);
      showCoinPop(REWARDED_COIN_BONUS + achRes.bonusCoins);
      if (achRes.newAchievements.length > 0) crazyGames.happytime();
      showToast(`+${REWARDED_COIN_BONUS} bonus coins earned!`);
    } else {
      showToast('Ad unavailable right now. Please try again later.');
    }
  }, [adBusy, levelBonusClaimed, theme, showToast, showCoinPop]);

  const handleRewardedRevive = useCallback(async () => {
    if (adBusy) return;
    const result = await crazyGames.requestAd('rewarded', {
      onStart: () => setAdBusy(true),
      onEnd: () => {
        setAdBusy(false);
        setAdsAvailable(crazyGames.isAdSupported());
      },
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
      onEnd: () => {
        setAdBusy(false);
        setAdsAvailable(crazyGames.isAdSupported());
      },
    });
    if (result === 'finished') {
      gameAudio.playHint();
      setSave((prev) => ({ ...prev, freeHints: prev.freeHints + 1 }));
      showToast('+1 free hint earned!');
    } else {
      showToast('Ad unavailable right now. Please try again later.');
    }
  }, [adBusy, showToast]);

  // Single Android hardware Back button (popstate) listener:
  // closes active modal -> pause/overlay -> SETTINGS -> GAME -> LEVELS -> MENU
  const navStateRef = useRef({
    screen,
    overlay,
    settingsReturnTo,
    showDailyModal,
    showHowToModal,
    showAchievementsModal,
    adBusy,
    modesStageIndex,
    activeTimeAttackTier,
    activeSurvival,
    activeBossId,
    modesSubView,
  });
  navStateRef.current = {
    screen,
    overlay,
    settingsReturnTo,
    showDailyModal,
    showHowToModal,
    showAchievementsModal,
    adBusy,
    modesStageIndex,
    activeTimeAttackTier,
    activeSurvival,
    activeBossId,
    modesSubView,
  };
  const backGuardActiveRef = useRef(false);

  const needsBackGuard =
    (screen !== 'SPLASH' && screen !== 'MENU') ||
    overlay !== 'NONE' ||
    showDailyModal ||
    showHowToModal ||
    showAchievementsModal;

  useEffect(() => {
    if (needsBackGuard && !backGuardActiveRef.current) {
      try {
        window.history.pushState({ arrowEscapeNav: true }, '');
        backGuardActiveRef.current = true;
      } catch {
        // Ignore restricted history environments
      }
    } else if (!needsBackGuard && backGuardActiveRef.current) {
      backGuardActiveRef.current = false;
    }
  }, [needsBackGuard]);

  useEffect(() => {
    const onPopState = () => {
      const nav = navStateRef.current;
      if (nav.adBusy) {
        try {
          window.history.pushState({ arrowEscapeNav: true }, '');
          backGuardActiveRef.current = true;
        } catch {
          // Ignore
        }
        return;
      }

      const stillDeepAfter = (nextScreen: Screen, nextOverlay: GameOverlay) =>
        (nextScreen !== 'SPLASH' && nextScreen !== 'MENU') || nextOverlay !== 'NONE';

      const keepGuardIfNeeded = (keep: boolean) => {
        if (keep) {
          try {
            window.history.pushState({ arrowEscapeNav: true }, '');
            backGuardActiveRef.current = true;
          } catch {
            backGuardActiveRef.current = false;
          }
        } else {
          backGuardActiveRef.current = false;
        }
      };

      if (nav.showDailyModal) {
        setShowDailyModal(false);
        keepGuardIfNeeded(stillDeepAfter(nav.screen, nav.overlay));
        return;
      }
      if (nav.showHowToModal) {
        setShowHowToModal(false);
        keepGuardIfNeeded(stillDeepAfter(nav.screen, nav.overlay));
        return;
      }
      if (nav.showAchievementsModal) {
        setShowAchievementsModal(false);
        keepGuardIfNeeded(stillDeepAfter(nav.screen, nav.overlay));
        return;
      }
      if (nav.overlay === 'PAUSED') {
        setOverlay('NONE');
        keepGuardIfNeeded(stillDeepAfter(nav.screen, 'NONE'));
        return;
      }
      if (nav.overlay === 'COMPLETE' || nav.overlay === 'GAME_OVER') {
        clearPendingLevelTimers();
        setOverlay('NONE');
        setScreen('LEVELS');
        keepGuardIfNeeded(true);
        return;
      }
      if (nav.screen === 'SETTINGS') {
        if (nav.settingsReturnTo === 'GAME') {
          setScreen('GAME');
          setOverlay('PAUSED');
        } else {
          setScreen('MENU');
        }
        keepGuardIfNeeded(nav.settingsReturnTo === 'GAME');
        return;
      }
      if (nav.screen === 'GAME') {
        clearPendingLevelTimers();
        setOverlay('NONE');
        setScreen('LEVELS');
        keepGuardIfNeeded(true);
        return;
      }
      if (nav.screen === 'MODES') {
        if (
          nav.modesStageIndex !== null ||
          nav.activeTimeAttackTier !== null ||
          nav.activeSurvival ||
          nav.activeBossId !== null
        ) {
          if (modeBackHandlerRef.current) {
            modeBackHandlerRef.current();
          } else {
            setModesStageIndex(null);
            setActiveTimeAttackTier(null);
            setActiveSurvival(false);
            setActiveBossId(null);
            setModesGameplayActive(false);
          }
          keepGuardIfNeeded(true);
          return;
        }
        if (nav.modesSubView !== 'root') {
          setModesSubView('root');
          keepGuardIfNeeded(true);
          return;
        }
        setScreen('MENU');
        keepGuardIfNeeded(false);
        return;
      }
      if (nav.screen === 'LEVELS' || nav.screen === 'THEMES') {
        setScreen('MENU');
        keepGuardIfNeeded(false);
        return;
      }
      backGuardActiveRef.current = false;
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [clearPendingLevelTimers]);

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
  const bestForCurrentLevel = level ? (save.progress[level.id]?.bestScore ?? 0) : 0;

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
          onOpenModes={() => {
            gameAudio.unlock();
            gameAudio.playUi();
            setModesStageIndex(null);
            setActiveTimeAttackTier(null);
            setActiveSurvival(false);
            setActiveBossId(null);
            setModesSubView('root');
            setModesGameplayActive(false);
            setScreen('MODES');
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
        <Suspense fallback={<ScreenFallback bg={theme.canvasBg} color={theme.textSecondary} />}>
          <LevelSelectScreen
            theme={theme}
            save={save}
            onBack={() => {
              gameAudio.playUi();
              setScreen('MENU');
            }}
            onSelectLevel={(id) => startLevel(id)}
          />
        </Suspense>
      )}

      {screen === 'MODES' && (
        <Suspense fallback={<ScreenFallback bg={theme.canvasBg} color={theme.textSecondary} />}>
          {modesStageIndex === null &&
          activeTimeAttackTier === null &&
          !activeSurvival &&
          activeBossId === null ? (
            <ModesHubScreen
              theme={theme}
              save={save}
              subView={modesSubView}
              onChangeSubView={(view) => {
                gameAudio.playUi();
                setModesSubView(view);
              }}
              onBack={() => {
                gameAudio.playUi();
                setModesGameplayActive(false);
                setModesSubView('root');
                setScreen('MENU');
              }}
              onSelectLimitedMovesStage={(idx) => {
                gameAudio.unlock();
                gameAudio.playUi();
                setActiveTimeAttackTier(null);
                setActiveSurvival(false);
                setActiveBossId(null);
                setModesStageIndex(idx);
              }}
              onSelectTimeAttackTier={(tier) => {
                gameAudio.unlock();
                gameAudio.playUi();
                setModesStageIndex(null);
                setActiveSurvival(false);
                setActiveBossId(null);
                setActiveTimeAttackTier(tier);
              }}
              onSelectSurvival={() => {
                gameAudio.unlock();
                gameAudio.playUi();
                setModesStageIndex(null);
                setActiveTimeAttackTier(null);
                setActiveBossId(null);
                setActiveSurvival(true);
              }}
              onSelectBoss={(bossId) => {
                gameAudio.unlock();
                gameAudio.playUi();
                setModesStageIndex(null);
                setActiveTimeAttackTier(null);
                setActiveSurvival(false);
                setActiveBossId(bossId);
              }}
            />
          ) : activeBossId !== null ? (
            <BossChallengeShell
              theme={theme}
              save={save}
              bossId={activeBossId}
              platformMuted={platformMuted}
              adBusy={adBusy}
              isPageVisible={isPageVisible}
              onSaveChange={(updater) => setSave(updater)}
              onToast={showToast}
              onCoinPop={showCoinPop}
              onConfetti={(palette) => particlesRef.current?.emitConfetti(palette)}
              onToggleAudio={() => {
                if (platformMuted) {
                  showToast('Audio muted by platform setting');
                  return;
                }
                gameAudio.unlock();
                const anyOn = saveRef.current.settings.sfxEnabled || saveRef.current.settings.musicEnabled;
                if (anyOn) {
                  preMuteRef.current = {
                    sfxEnabled: saveRef.current.settings.sfxEnabled,
                    musicEnabled: saveRef.current.settings.musicEnabled,
                  };
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: false,
                      musicEnabled: false,
                    },
                  }));
                } else {
                  const restoreSfx =
                    preMuteRef.current.sfxEnabled || !preMuteRef.current.musicEnabled;
                  const restoreMusic = preMuteRef.current.musicEnabled;
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: restoreSfx,
                      musicEnabled: restoreMusic,
                    },
                  }));
                  gameAudio.playUi();
                }
              }}
              onExitToBosses={() => {
                setModesGameplayActive(false);
                setActiveBossId(null);
                setModesSubView('boss_challenge');
              }}
              onExitToMenu={() => {
                setModesGameplayActive(false);
                setActiveBossId(null);
                setActiveSurvival(false);
                setActiveTimeAttackTier(null);
                setModesStageIndex(null);
                setModesSubView('root');
                setScreen('MENU');
              }}
              onGameplayActiveChange={setModesGameplayActive}
              onRegisterBackHandler={(fn) => {
                modeBackHandlerRef.current = fn;
              }}
            />
          ) : activeSurvival ? (
            <SurvivalShell
              theme={theme}
              save={save}
              platformMuted={platformMuted}
              adBusy={adBusy}
              isPageVisible={isPageVisible}
              onSaveChange={(updater) => setSave(updater)}
              onToast={showToast}
              onCoinPop={showCoinPop}
              onConfetti={(palette) => particlesRef.current?.emitConfetti(palette)}
              onToggleAudio={() => {
                if (platformMuted) {
                  showToast('Audio muted by platform setting');
                  return;
                }
                gameAudio.unlock();
                const anyOn = saveRef.current.settings.sfxEnabled || saveRef.current.settings.musicEnabled;
                if (anyOn) {
                  preMuteRef.current = {
                    sfxEnabled: saveRef.current.settings.sfxEnabled,
                    musicEnabled: saveRef.current.settings.musicEnabled,
                  };
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: false,
                      musicEnabled: false,
                    },
                  }));
                } else {
                  const restoreSfx =
                    preMuteRef.current.sfxEnabled || !preMuteRef.current.musicEnabled;
                  const restoreMusic = preMuteRef.current.musicEnabled;
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: restoreSfx,
                      musicEnabled: restoreMusic,
                    },
                  }));
                  gameAudio.playUi();
                }
              }}
              onExitToHub={() => {
                setModesGameplayActive(false);
                setActiveSurvival(false);
                setModesSubView('root');
              }}
              onExitToMenu={() => {
                setModesGameplayActive(false);
                setActiveSurvival(false);
                setActiveTimeAttackTier(null);
                setModesStageIndex(null);
                setModesSubView('root');
                setScreen('MENU');
              }}
              onGameplayActiveChange={setModesGameplayActive}
              onRegisterBackHandler={(fn) => {
                modeBackHandlerRef.current = fn;
              }}
            />
          ) : activeTimeAttackTier !== null ? (
            <TimeAttackShell
              theme={theme}
              save={save}
              tier={activeTimeAttackTier}
              platformMuted={platformMuted}
              adBusy={adBusy}
              isPageVisible={isPageVisible}
              onSaveChange={(updater) => setSave(updater)}
              onToast={showToast}
              onCoinPop={showCoinPop}
              onConfetti={(palette) => particlesRef.current?.emitConfetti(palette)}
              onToggleAudio={() => {
                if (platformMuted) {
                  showToast('Audio muted by platform setting');
                  return;
                }
                gameAudio.unlock();
                const anyOn = saveRef.current.settings.sfxEnabled || saveRef.current.settings.musicEnabled;
                if (anyOn) {
                  preMuteRef.current = {
                    sfxEnabled: saveRef.current.settings.sfxEnabled,
                    musicEnabled: saveRef.current.settings.musicEnabled,
                  };
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: false,
                      musicEnabled: false,
                    },
                  }));
                } else {
                  const restoreSfx =
                    preMuteRef.current.sfxEnabled || !preMuteRef.current.musicEnabled;
                  const restoreMusic = preMuteRef.current.musicEnabled;
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: restoreSfx,
                      musicEnabled: restoreMusic,
                    },
                  }));
                  gameAudio.playUi();
                }
              }}
              onExitToTiers={() => {
                setModesGameplayActive(false);
                setActiveTimeAttackTier(null);
                setModesSubView('time_attack');
              }}
              onExitToMenu={() => {
                setModesGameplayActive(false);
                setActiveTimeAttackTier(null);
                setModesStageIndex(null);
                setModesSubView('root');
                setScreen('MENU');
              }}
              onGameplayActiveChange={setModesGameplayActive}
              onRegisterBackHandler={(fn) => {
                modeBackHandlerRef.current = fn;
              }}
            />
          ) : (
            <ModeGameShell
              theme={theme}
              save={save}
              stageIndex={modesStageIndex!}
              platformMuted={platformMuted}
              adBusy={adBusy}
              isPageVisible={isPageVisible}
              onSaveChange={(updater) => setSave(updater)}
              onToast={showToast}
              onCoinPop={showCoinPop}
              onConfetti={(palette) => particlesRef.current?.emitConfetti(palette)}
              onToggleAudio={() => {
                if (platformMuted) {
                  showToast('Audio muted by platform setting');
                  return;
                }
                gameAudio.unlock();
                const anyOn = saveRef.current.settings.sfxEnabled || saveRef.current.settings.musicEnabled;
                if (anyOn) {
                  preMuteRef.current = {
                    sfxEnabled: saveRef.current.settings.sfxEnabled,
                    musicEnabled: saveRef.current.settings.musicEnabled,
                  };
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: false,
                      musicEnabled: false,
                    },
                  }));
                } else {
                  const restoreSfx =
                    preMuteRef.current.sfxEnabled || !preMuteRef.current.musicEnabled;
                  const restoreMusic = preMuteRef.current.musicEnabled;
                  setSave((prev) => ({
                    ...prev,
                    settings: {
                      ...prev.settings,
                      sfxEnabled: restoreSfx,
                      musicEnabled: restoreMusic,
                    },
                  }));
                  gameAudio.playUi();
                }
              }}
              onChangeStage={(nextIdx) => {
                gameAudio.playUi();
                setModesStageIndex(nextIdx);
              }}
              onExitToStages={() => {
                setModesGameplayActive(false);
                setModesStageIndex(null);
                setModesSubView('limited_moves');
              }}
              onExitToMenu={() => {
                setModesGameplayActive(false);
                setModesStageIndex(null);
                setActiveTimeAttackTier(null);
                setActiveSurvival(false);
                setModesSubView('root');
                setScreen('MENU');
              }}
              onGameplayActiveChange={setModesGameplayActive}
              onRegisterBackHandler={(fn) => {
                modeBackHandlerRef.current = fn;
              }}
            />
          )}
        </Suspense>
      )}

      {screen === 'THEMES' && (
        <Suspense fallback={<ScreenFallback bg={theme.canvasBg} color={theme.textSecondary} />}>
          <ThemesScreen
            theme={theme}
            save={save}
            onBack={() => {
              gameAudio.playUi();
              setScreen('MENU');
            }}
            onSelectTheme={(id) => {
              gameAudio.playUi();
              const nextSave = { ...saveRef.current, activeThemeId: id };
              saveRef.current = nextSave;
              setSave(nextSave);
              showToast('Theme equipped');
            }}
            onBuyTheme={(id, cost) => {
              const label = getThemeById(id).name;
              const buyRes = purchaseCosmetic(saveRef.current, {
                kind: 'theme',
                itemId: id,
                cost,
                label: `Theme: ${label}`,
              });
              if (!buyRes.ok) {
                gameAudio.playBlocked();
                showToast(
                  buyRes.reason === 'already_owned'
                    ? 'Theme already unlocked'
                    : `Insufficient coins — need ${cost}c`
                );
                return;
              }
              const achRes = applyAchievementsAtomic(buyRes.nextSave);
              saveRef.current = achRes.nextSave;
              setSave(achRes.nextSave);
              gameAudio.playCoin();
              showCoinPop(-cost);
              if (achRes.newAchievements.length > 0) {
                crazyGames.happytime();
                showToast(`${label} unlocked + Trophy (+${achRes.bonusCoins}c)!`);
              } else {
                showToast(`${label} unlocked & equipped!`);
              }
            }}
            onSelectSkin={(id) => {
              gameAudio.playUi();
              const nextSave = { ...saveRef.current, activeSkinId: id };
              saveRef.current = nextSave;
              setSave(nextSave);
              showToast(id === 'classic' ? 'Classic Arrow equipped' : `${getSkinById(id).name} equipped`);
            }}
            onBuySkin={(id, cost) => {
              const label = getSkinById(id).name;
              const buyRes = purchaseCosmetic(saveRef.current, {
                kind: 'skin',
                itemId: id,
                cost,
                label: `Skin: ${label}`,
              });
              if (!buyRes.ok) {
                gameAudio.playBlocked();
                showToast(
                  buyRes.reason === 'already_owned'
                    ? 'Skin already unlocked'
                    : `Insufficient coins — need ${cost}c`
                );
                return;
              }
              const achRes = applyAchievementsAtomic(buyRes.nextSave);
              saveRef.current = achRes.nextSave;
              setSave(achRes.nextSave);
              gameAudio.playCoin();
              showCoinPop(-cost);
              if (achRes.newAchievements.length > 0) {
                crazyGames.happytime();
                showToast(`${label} unlocked + Trophy (+${achRes.bonusCoins}c)!`);
              } else {
                showToast(`${label} unlocked & equipped!`);
              }
            }}
            onUnlockByAchievement={(kind, itemId, name) => {
              const buyRes = purchaseCosmetic(saveRef.current, {
                kind,
                itemId,
                cost: 0,
                label: `Trophy Unlock: ${name}`,
              });
              if (!buyRes.ok) return;
              const achRes = applyAchievementsAtomic(buyRes.nextSave);
              saveRef.current = achRes.nextSave;
              setSave(achRes.nextSave);
              gameAudio.playCoin();
              particlesRef.current?.emitConfetti(getThemeConfettiPalette(theme));
              crazyGames.happytime();
              showToast(`${name} claimed free & equipped!`);
            }}
          />
        </Suspense>
      )}

      {screen === 'SETTINGS' && (
        <Suspense fallback={<ScreenFallback bg={theme.canvasBg} color={theme.textSecondary} />}>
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
        </Suspense>
      )}

      {screen === 'GAME' && level && (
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

              <GameTimer
                running={isGameplayActive}
                resetKey={`${level.id}-${attemptKey}`}
                elapsedRef={elapsedRef}
                textColor={theme.textPrimary}
                iconColor={theme.textSecondary}
              />

              <div className="font-mono-num" style={{ color: theme.textSecondary }}>
                <span style={{ color: theme.textPrimary }}>{moves}</span> moves
              </div>

              <div className="font-mono-num" style={{ color: theme.textSecondary }}>
                <span style={{ color: theme.textPrimary }}>{remainingCount}</span> left
              </div>
            </div>
          </header>

          {/* Center Interactive Game Board */}
          <main
            className={`relative flex flex-1 flex-col items-center justify-center py-2 ${
              level.size >= 9 ? 'px-1.5 sm:px-3' : 'px-3'
            }`}
          >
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

            <Suspense
              fallback={
                <div
                  className="flex aspect-square w-full max-w-[min(96vw,500px)] items-center justify-center rounded-2xl text-xs font-semibold"
                  style={{
                    backgroundColor: theme.boardBg,
                    color: theme.textSecondary,
                    border: `1px solid ${theme.boardBorder}`,
                  }}
                >
                  <span className="opacity-70">Preparing board...</span>
                </div>
              }
            >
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
                skinId={save.activeSkinId ?? 'classic'}
                skinGlowColor={activeSkin.glowColor}
              />
            </Suspense>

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
                    return;
                  }
                  gameAudio.unlock();
                  const anyOn = save.settings.sfxEnabled || save.settings.musicEnabled;
                  if (anyOn) {
                    preMuteRef.current = {
                      sfxEnabled: save.settings.sfxEnabled,
                      musicEnabled: save.settings.musicEnabled,
                    };
                    setSave((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        sfxEnabled: false,
                        musicEnabled: false,
                      },
                    }));
                  } else {
                    const restoreSfx =
                      preMuteRef.current.sfxEnabled || !preMuteRef.current.musicEnabled;
                    const restoreMusic = preMuteRef.current.musicEnabled;
                    setSave((prev) => ({
                      ...prev,
                      settings: {
                        ...prev.settings,
                        sfxEnabled: restoreSfx,
                        musicEnabled: restoreMusic,
                      },
                    }));
                    gameAudio.playUi();
                  }
                }}
                aria-label={
                  platformMuted
                    ? 'Audio muted by platform'
                    : save.settings.sfxEnabled || save.settings.musicEnabled
                      ? 'Mute all audio'
                      : 'Unmute audio'
                }
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${theme.surfaceBorder}`,
                }}
              >
                {(save.settings.sfxEnabled || save.settings.musicEnabled) && !platformMuted ? (
                  <Volume2 className="h-5 w-5" />
                ) : (
                  <VolumeX className="h-5 w-5" style={{ color: theme.textSecondary }} />
                )}
                <span>
                  {platformMuted
                    ? 'Muted*'
                    : save.settings.sfxEnabled || save.settings.musicEnabled
                      ? 'Sound'
                      : 'Muted'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  gameAudio.unlock();
                  gameAudio.playUi();
                  setShowDailyModal(true);
                }}
                aria-label={`Open Rewards Center (${save.coins} coins)`}
                className="flex h-16 flex-col items-center justify-center gap-1 rounded-2xl text-[11px] font-semibold cursor-pointer transition-transform active:scale-95 [@media(max-height:500px)]:h-12 [@media(max-height:500px)]:gap-0.5"
                style={{
                  backgroundColor: theme.surfaceBg,
                  border: `1px solid ${dailyReady ? theme.gold : theme.surfaceBorder}`,
                }}
              >
                <Coins className="h-4 w-4" style={{ color: theme.gold }} />
                <span className="font-mono-num">{save.coins}</span>
              </button>
            </div>
          </footer>
        </div>
      )}

      {/* Lazy-loaded Overlays */}
      <Suspense fallback={null}>
        {overlay === 'PAUSED' && level && (
          <PauseModal
            theme={theme}
            levelId={level.id}
            adBusy={adBusy}
            onWatchAdForHint={adsAvailable ? handleRewardedHint : undefined}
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

        {overlay === 'COMPLETE' && level && completionResult && (
          <LevelCompleteModal
            theme={theme}
            result={completionResult}
            hasNext={level.id < IMPLEMENTED_LEVELS}
            adBusy={adBusy}
            bonusClaimed={levelBonusClaimed}
            onWatchAdBonus={adsAvailable ? handleRewardedBonusCoins : undefined}
            onNext={handleNextLevelWithAd}
            onReplay={() => startLevel(level.id)}
            onLevels={() => {
              gameAudio.playUi();
              setOverlay('NONE');
              setScreen('LEVELS');
            }}
          />
        )}

        {overlay === 'GAME_OVER' && level && (
          <GameOverModal
            theme={theme}
            coins={save.coins}
            reviveCost={REVIVE_COST}
            adBusy={adBusy}
            onWatchAdRevive={adsAvailable ? handleRewardedRevive : undefined}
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
          <RewardsModal
            theme={theme}
            save={save}
            canClaimLogin={dailyReady}
            currentDay={dailyInfo.day}
            streak={save.dailyStreak}
            onClaimLogin={handleClaimDaily}
            onClaimChallenge={handleClaimChallenge}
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
      </Suspense>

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

      {/* Animated floating coin feedback */}
      {coinPop && (
        <div
          key={coinPop.key}
          className="anim-coin-float pointer-events-none fixed left-1/2 top-24 z-50 flex items-center gap-1 rounded-full px-3 py-1 font-mono-num text-xs font-extrabold shadow-lg"
          style={{
            backgroundColor: coinPop.delta > 0 ? theme.gold : theme.danger,
            color: '#FFFFFF',
          }}
          aria-live="polite"
        >
          <Coins className="h-3.5 w-3.5" />
          <span>{coinPop.delta > 0 ? `+${coinPop.delta}` : coinPop.delta}</span>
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
