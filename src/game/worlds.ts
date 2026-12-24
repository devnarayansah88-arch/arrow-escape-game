export const PLANNED_TOTAL_LEVELS = 500;
export const IMPLEMENTED_LEVELS = 150;
export const LEVELS_PER_WORLD = 50;
export const TOTAL_WORLDS = 10;

export type WorldStatus = 'playable' | 'upcoming' | 'locked_future';

export type BoardShape = 'square' | 'masked_corners' | 'corridor' | 'ring';

export type WorldMechanicTag =
  | 'classic_ray'
  | 'dependency_chains'
  | 'interlocking_chambers'
  | 'narrow_corridors'
  | 'rotational_intro'
  | 'gates_preview'
  | 'multi_stage_preview'
  | 'mastery_mix';

export interface WorldVisualAccent {
  primary: string;
  secondary: string;
  surfaceTint: string;
  glow: string;
  badgeText: string;
  atmosphere: string;
}

export interface WorldBoardMetadata {
  minSize: number;
  maxSize: number;
  defaultShape: BoardShape;
  shapes: BoardShape[];
  gridRange: string;
}

export interface WorldDifficultyStage {
  label: string;
  startLevel: number;
  endLevel: number;
}

export interface WorldDifficultyProgression {
  startTier: string;
  endTier: string;
  label: string;
  summary: string;
  stages: WorldDifficultyStage[];
}

export interface WorldTutorialMetadata {
  hasTutorial: boolean;
  tutorialLevelIds: number[];
  summary?: string;
}

export interface WorldUnlockRequirement {
  type: 'default' | 'reach_level' | 'clear_world';
  requiredLevel?: number;
  requiredWorldId?: number;
  requiredStars?: number;
  summary: string;
}

export interface WorldCompletionReward {
  coins: number;
  freeHints: number;
  badgeLabel: string;
  achievementId?: string;
}

export interface WorldUnlockEvaluation {
  status: WorldStatus;
  unlocked: boolean;
  playable: boolean;
  reason: string;
}

export interface WorldProgressSnapshot {
  unlockedLevel: number;
  totalStars?: number;
  completedByWorld?: Record<number, number>;
}

export interface WorldDef {
  id: number; // 1..10
  name: string;
  subtitle: string;
  description: string;
  startLevel: number;
  endLevel: number;
  implemented: boolean;
  status: WorldStatus;
  difficultyLabel: string;
  gridRange: string;
  accent: WorldVisualAccent;
  board: WorldBoardMetadata;
  difficulty: WorldDifficultyProgression;
  mechanics: WorldMechanicTag[];
  tutorial: WorldTutorialMetadata;
  unlockRequirement: WorldUnlockRequirement;
  completionReward: WorldCompletionReward;
}

export const MECHANIC_TAG_LABELS: Record<WorldMechanicTag, string> = {
  classic_ray: 'Classic Rays',
  dependency_chains: 'Dependency Chains',
  interlocking_chambers: 'Interlocking Chambers',
  narrow_corridors: 'Narrow Corridors',
  rotational_intro: 'Dynamic Rotation (Planned)',
  gates_preview: 'Gate Locks (Planned)',
  multi_stage_preview: 'Multi-Stage Paths (Planned)',
  mastery_mix: 'Mastery Mix (Planned)',
};

export const WORLDS: WorldDef[] = [
  {
    id: 1,
    name: 'Training Grounds',
    subtitle: 'Learn blocking rays, chains & clean escapes',
    description:
      'Foundation boards designed to teach ray blocking, clear exit sequencing, and multi-move planning across compact grids.',
    startLevel: 1,
    endLevel: 50,
    implemented: true,
    status: 'playable',
    difficultyLabel: 'Easy–Hard',
    gridRange: '4×4–6×6',
    accent: {
      primary: '#1D4ED8',
      secondary: '#15803D',
      surfaceTint: 'rgba(29, 78, 216, 0.10)',
      glow: 'rgba(29, 78, 216, 0.28)',
      badgeText: '#1E3A8A',
      atmosphere: 'Crisp navy-blue academy boards with clear sightlines',
    },
    board: {
      minSize: 4,
      maxSize: 6,
      defaultShape: 'square',
      shapes: ['square'],
      gridRange: '4×4–6×6',
    },
    difficulty: {
      startTier: 'Easy',
      endTier: 'Hard',
      label: 'Easy–Hard',
      summary: 'Gentle onboarding into structured mid-depth escapes.',
      stages: [
        { label: 'Foundations', startLevel: 1, endLevel: 20 },
        { label: 'Chain Building', startLevel: 21, endLevel: 40 },
        { label: 'First Gauntlet', startLevel: 41, endLevel: 50 },
      ],
    },
    mechanics: ['classic_ray', 'dependency_chains'],
    tutorial: {
      hasTutorial: true,
      tutorialLevelIds: [1],
      summary: 'Interactive 2-step starter guide on Level 1.',
    },
    unlockRequirement: {
      type: 'default',
      summary: 'Unlocked from the start',
    },
    completionReward: {
      coins: 100,
      freeHints: 1,
      badgeLabel: 'Cadet Cleared',
    },
  },
  {
    id: 2,
    name: 'Arrow Valley',
    subtitle: 'Deeper locks & wider tactical boards',
    description:
      'Expanded tactical grids introducing interlocking chambers, layered blockers, and high-precision exit order discipline.',
    startLevel: 51,
    endLevel: 100,
    implemented: true,
    status: 'playable',
    difficultyLabel: 'Hard–Expert',
    gridRange: '6×6–10×10',
    accent: {
      primary: '#15803D',
      secondary: '#1E3A8A',
      surfaceTint: 'rgba(21, 128, 61, 0.10)',
      glow: 'rgba(21, 128, 61, 0.28)',
      badgeText: '#14532D',
      atmosphere: 'Focused emerald terrain with wide tactical intersections',
    },
    board: {
      minSize: 6,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square'],
      gridRange: '6×6–10×10',
    },
    difficulty: {
      startTier: 'Hard',
      endTier: 'Expert',
      label: 'Hard–Expert',
      summary: 'Stepped escalation from deep locks to full 10×10 expert boards.',
      stages: [
        { label: 'Advanced Expert', startLevel: 51, endLevel: 60 },
        { label: 'Master Locks', startLevel: 61, endLevel: 80 },
        { label: 'Grandmaster Valley', startLevel: 81, endLevel: 100 },
      ],
    },
    mechanics: ['classic_ray', 'dependency_chains', 'interlocking_chambers', 'narrow_corridors'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 1,
      requiredLevel: 51,
      summary: 'Reach Level 51 by clearing World 1',
    },
    completionReward: {
      coins: 150,
      freeHints: 2,
      badgeLabel: 'Valley Tactician',
    },
  },
  {
    id: 3,
    name: 'Mind Maze',
    subtitle: 'Very hard interlocking chains & tight openings',
    description:
      'Dense interlocking mazes crafted for careful lookahead, tight exit corridors, and multi-branch dependency solving.',
    startLevel: 101,
    endLevel: 150,
    implemented: true,
    status: 'playable',
    difficultyLabel: 'Very Hard',
    gridRange: '7×7–10×10',
    accent: {
      primary: '#D97706',
      secondary: '#1E3A8A',
      surfaceTint: 'rgba(217, 119, 6, 0.12)',
      glow: 'rgba(217, 119, 6, 0.30)',
      badgeText: '#92400E',
      atmosphere: 'Warm saffron labyrinth over deep navy precision',
    },
    board: {
      minSize: 7,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square'],
      gridRange: '7×7–10×10',
    },
    difficulty: {
      startTier: 'Very Hard',
      endTier: 'Very Hard',
      label: 'Very Hard',
      summary: 'Sustained high-density interlocking puzzle mastery.',
      stages: [
        { label: 'Inner Labyrinth', startLevel: 101, endLevel: 120 },
        { label: 'Tight Corridors', startLevel: 121, endLevel: 135 },
        { label: 'Maze Finale', startLevel: 136, endLevel: 150 },
      ],
    },
    mechanics: ['classic_ray', 'dependency_chains', 'interlocking_chambers', 'narrow_corridors'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 2,
      requiredLevel: 101,
      summary: 'Reach Level 101 by clearing World 2',
    },
    completionReward: {
      coins: 225,
      freeHints: 2,
      badgeLabel: 'Maze Solver',
      achievementId: 'world3_complete',
    },
  },
  {
    id: 4,
    name: 'Logic Storm',
    subtitle: 'Upcoming — Advanced mechanics & expert finale',
    description:
      'High-voltage futuristic puzzle gauntlet introducing new mechanics progressively toward an expert finale. Metadata only — levels 151–200 are pending Stage 3 mechanics & full solver validation.',
    startLevel: 151,
    endLevel: 200,
    implemented: false,
    status: 'upcoming',
    difficultyLabel: 'Advanced–Expert',
    gridRange: '8×8–10×10',
    accent: {
      primary: '#0EA5E9',
      secondary: '#22D3EE',
      surfaceTint: 'rgba(14, 165, 233, 0.14)',
      glow: 'rgba(34, 211, 238, 0.35)',
      badgeText: '#0B1E3D',
      atmosphere: 'Electric blue, deep navy & cyan futuristic puzzle atmosphere',
    },
    board: {
      minSize: 8,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square', 'masked_corners', 'corridor'],
      gridRange: '8×8–10×10',
    },
    difficulty: {
      startTier: 'Advanced',
      endTier: 'Expert',
      label: 'Advanced–Expert',
      summary: 'Advanced entry ramping through new mechanics to an expert finale.',
      stages: [
        { label: 'Advanced Entry', startLevel: 151, endLevel: 165 },
        { label: 'Mechanic Escalation', startLevel: 166, endLevel: 185 },
        { label: 'Expert Finale', startLevel: 186, endLevel: 200 },
      ],
    },
    mechanics: ['dependency_chains', 'interlocking_chambers', 'rotational_intro', 'gates_preview'],
    tutorial: {
      hasTutorial: true,
      tutorialLevelIds: [151, 166],
      summary: 'Planned onboarding slots for Stage 3 mechanics (not yet playable).',
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 3,
      requiredLevel: 151,
      summary: 'Complete World 3: Mind Maze (Levels 101–150) — Coming soon',
    },
    completionReward: {
      coins: 300,
      freeHints: 3,
      badgeLabel: 'Storm Survivor',
    },
  },
  {
    id: 5,
    name: 'Master Grid',
    subtitle: 'Planned future world — Levels 201–250',
    description:
      'Symmetrical precision matrices pairing long-range blocking chains with tighter board silhouettes.',
    startLevel: 201,
    endLevel: 250,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Master',
    gridRange: '8×8–10×10',
    accent: {
      primary: '#2563EB',
      secondary: '#0F766E',
      surfaceTint: 'rgba(37, 99, 235, 0.08)',
      glow: 'rgba(37, 99, 235, 0.22)',
      badgeText: '#1E3A8A',
      atmosphere: 'Structured blueprint grids under cool slate lighting',
    },
    board: {
      minSize: 8,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square', 'ring'],
      gridRange: '8×8–10×10',
    },
    difficulty: {
      startTier: 'Master',
      endTier: 'Master',
      label: 'Master',
      summary: 'Sustained master-tier planning with minimal safe openings.',
      stages: [
        { label: 'Core Grids', startLevel: 201, endLevel: 225 },
        { label: 'Precision Lock', startLevel: 226, endLevel: 250 },
      ],
    },
    mechanics: ['dependency_chains', 'interlocking_chambers', 'gates_preview'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 4,
      requiredLevel: 201,
      summary: 'Complete World 4: Logic Storm — Future release',
    },
    completionReward: {
      coins: 350,
      freeHints: 3,
      badgeLabel: 'Grid Master',
    },
  },
  {
    id: 6,
    name: 'Shadow Paths',
    subtitle: 'Planned future world — Levels 251–300',
    description:
      'Misleading opening rays and layered decoys that reward patient chain verification before tapping.',
    startLevel: 251,
    endLevel: 300,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Master',
    gridRange: '8×8–10×10',
    accent: {
      primary: '#334155',
      secondary: '#0EA5E9',
      surfaceTint: 'rgba(51, 65, 85, 0.10)',
      glow: 'rgba(51, 65, 85, 0.24)',
      badgeText: '#1E293B',
      atmosphere: 'Deep twilight corridors with crisp edge highlights',
    },
    board: {
      minSize: 8,
      maxSize: 10,
      defaultShape: 'corridor',
      shapes: ['square', 'corridor', 'masked_corners'],
      gridRange: '8×8–10×10',
    },
    difficulty: {
      startTier: 'Master',
      endTier: 'Master+',
      label: 'Master',
      summary: 'Deceptive multi-path sequences and tight choke points.',
      stages: [
        { label: 'Split Paths', startLevel: 251, endLevel: 275 },
        { label: 'Shadow Gauntlet', startLevel: 276, endLevel: 300 },
      ],
    },
    mechanics: ['narrow_corridors', 'interlocking_chambers', 'multi_stage_preview'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 5,
      requiredLevel: 251,
      summary: 'Complete World 5: Master Grid — Future release',
    },
    completionReward: {
      coins: 400,
      freeHints: 3,
      badgeLabel: 'Pathfinder',
    },
  },
  {
    id: 7,
    name: 'Brain Crusher',
    subtitle: 'Planned future world — Levels 301–350',
    description:
      'High-density 9×9 and 10×10 tactical knots demanding full-board dependency tracking.',
    startLevel: 301,
    endLevel: 350,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Extreme',
    gridRange: '9×9–10×10',
    accent: {
      primary: '#B45309',
      secondary: '#1E3A8A',
      surfaceTint: 'rgba(180, 83, 9, 0.10)',
      glow: 'rgba(180, 83, 9, 0.24)',
      badgeText: '#78350F',
      atmosphere: 'Amber forged puzzles built for intense deduction',
    },
    board: {
      minSize: 9,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square', 'ring'],
      gridRange: '9×9–10×10',
    },
    difficulty: {
      startTier: 'Extreme',
      endTier: 'Extreme',
      label: 'Extreme',
      summary: 'Dense interlocking puzzles with long critical chains.',
      stages: [
        { label: 'Heavy Locks', startLevel: 301, endLevel: 325 },
        { label: 'Knot Core', startLevel: 326, endLevel: 350 },
      ],
    },
    mechanics: ['dependency_chains', 'interlocking_chambers', 'mastery_mix'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 6,
      requiredLevel: 301,
      summary: 'Complete World 6: Shadow Paths — Future release',
    },
    completionReward: {
      coins: 450,
      freeHints: 4,
      badgeLabel: 'Iron Mind',
    },
  },
  {
    id: 8,
    name: 'Impossible Zone',
    subtitle: 'Planned future world — Levels 351–400',
    description:
      'Extreme multi-stage dependency structures testing patience, sequencing, and error-free execution.',
    startLevel: 351,
    endLevel: 400,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Extreme',
    gridRange: '9×9–10×10',
    accent: {
      primary: '#0F766E',
      secondary: '#D97706',
      surfaceTint: 'rgba(15, 118, 110, 0.10)',
      glow: 'rgba(15, 118, 110, 0.24)',
      badgeText: '#134E4A',
      atmosphere: 'Minimalist teal monolith boards with stark contrast',
    },
    board: {
      minSize: 9,
      maxSize: 10,
      defaultShape: 'masked_corners',
      shapes: ['square', 'masked_corners', 'corridor'],
      gridRange: '9×9–10×10',
    },
    difficulty: {
      startTier: 'Extreme',
      endTier: 'Extreme+',
      label: 'Extreme',
      summary: 'Near-zero slack sequences across large sculpted grids.',
      stages: [
        { label: 'Pressure Gate', startLevel: 351, endLevel: 375 },
        { label: 'Zero Margin', startLevel: 376, endLevel: 400 },
      ],
    },
    mechanics: ['narrow_corridors', 'multi_stage_preview', 'mastery_mix'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 7,
      requiredLevel: 351,
      summary: 'Complete World 7: Brain Crusher — Future release',
    },
    completionReward: {
      coins: 500,
      freeHints: 4,
      badgeLabel: 'Zone Breaker',
    },
  },
  {
    id: 9,
    name: 'Grandmaster Arena',
    subtitle: 'Planned future world — Levels 401–450',
    description:
      'Tournament-grade synthesis challenges blending every verified board shape and mechanic family.',
    startLevel: 401,
    endLevel: 450,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Grandmaster',
    gridRange: '9×9–10×10',
    accent: {
      primary: '#1E3A8A',
      secondary: '#D97706',
      surfaceTint: 'rgba(30, 58, 138, 0.10)',
      glow: 'rgba(217, 119, 6, 0.25)',
      badgeText: '#1E3A8A',
      atmosphere: 'Royal navy arena trimmed with saffron prestige accents',
    },
    board: {
      minSize: 9,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square', 'masked_corners', 'corridor', 'ring'],
      gridRange: '9×9–10×10',
    },
    difficulty: {
      startTier: 'Grandmaster',
      endTier: 'Grandmaster',
      label: 'Grandmaster',
      summary: 'Deep cross-directional logic with championship-level boards.',
      stages: [
        { label: 'Qualifiers', startLevel: 401, endLevel: 425 },
        { label: 'Finals', startLevel: 426, endLevel: 450 },
      ],
    },
    mechanics: ['dependency_chains', 'interlocking_chambers', 'narrow_corridors', 'mastery_mix'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 8,
      requiredLevel: 401,
      summary: 'Complete World 8: Impossible Zone — Future release',
    },
    completionReward: {
      coins: 600,
      freeHints: 5,
      badgeLabel: 'Arena Grandmaster',
    },
  },
  {
    id: 10,
    name: "Legend's Trial",
    subtitle: 'Planned future world — Levels 451–500',
    description:
      'The ultimate 10×10 endurance gauntlet sealing the 500-level Arrow Escape – Mind Challenge campaign.',
    startLevel: 451,
    endLevel: 500,
    implemented: false,
    status: 'locked_future',
    difficultyLabel: 'Legend',
    gridRange: '10×10',
    accent: {
      primary: '#D97706',
      secondary: '#15803D',
      surfaceTint: 'rgba(217, 119, 6, 0.12)',
      glow: 'rgba(217, 119, 6, 0.30)',
      badgeText: '#78350F',
      atmosphere: 'Ceremonial navy, emerald & saffron championship finale',
    },
    board: {
      minSize: 10,
      maxSize: 10,
      defaultShape: 'square',
      shapes: ['square', 'masked_corners', 'corridor', 'ring'],
      gridRange: '10×10',
    },
    difficulty: {
      startTier: 'Legend',
      endTier: 'Legend',
      label: 'Legend',
      summary: 'Peak complexity capstone across fifty 10×10 trials.',
      stages: [
        { label: 'Ascent', startLevel: 451, endLevel: 475 },
        { label: 'Crown Finale', startLevel: 476, endLevel: 500 },
      ],
    },
    mechanics: ['dependency_chains', 'interlocking_chambers', 'narrow_corridors', 'mastery_mix'],
    tutorial: {
      hasTutorial: false,
      tutorialLevelIds: [],
    },
    unlockRequirement: {
      type: 'clear_world',
      requiredWorldId: 9,
      requiredLevel: 451,
      summary: 'Complete World 9: Grandmaster Arena — Future release',
    },
    completionReward: {
      coins: 1000,
      freeHints: 5,
      badgeLabel: 'Arrow Escape Legend',
    },
  },
];

export function getWorldForLevel(levelId: number): WorldDef {
  const clamped = Math.max(1, Math.min(PLANNED_TOTAL_LEVELS, Math.floor(levelId)));
  const worldIdx = Math.floor((clamped - 1) / LEVELS_PER_WORLD);
  return WORLDS[worldIdx] ?? WORLDS[0];
}

export function getWorldById(worldId: number): WorldDef {
  return WORLDS.find((w) => w.id === worldId) ?? WORLDS[0];
}

export function getWorldStatus(world: WorldDef): WorldStatus {
  if (world.implemented) return 'playable';
  return world.status === 'upcoming' ? 'upcoming' : 'locked_future';
}

export function getImplementedWorlds(): WorldDef[] {
  return WORLDS.filter((w) => w.implemented);
}

export function getUpcomingWorlds(): WorldDef[] {
  return WORLDS.filter((w) => !w.implemented && w.status === 'upcoming');
}

export function getFutureWorlds(): WorldDef[] {
  return WORLDS.filter((w) => !w.implemented && w.status === 'locked_future');
}

/**
 * Pure unlock evaluator shared by UI and tests.
 * Strictly prevents any unimplemented world (Worlds 4–10) from unlocking prematurely.
 */
export function isWorldUnlockSatisfied(
  world: WorldDef,
  progress: WorldProgressSnapshot
): WorldUnlockEvaluation {
  const status = getWorldStatus(world);

  if (!world.implemented) {
    return {
      status,
      unlocked: false,
      playable: false,
      reason:
        status === 'upcoming'
          ? 'Upcoming world — levels are not released yet'
          : 'Future world — locked until released',
    };
  }

  const req = world.unlockRequirement;
  if (req.type === 'default' || world.id === 1) {
    return { status, unlocked: true, playable: true, reason: req.summary };
  }

  const safeUnlockedLevel = Math.max(1, Math.min(IMPLEMENTED_LEVELS, Math.floor(progress.unlockedLevel || 1)));
  if (req.type === 'reach_level') {
    const needed = req.requiredLevel ?? world.startLevel;
    const met = safeUnlockedLevel >= needed;
    return {
      status,
      unlocked: met,
      playable: met,
      reason: met ? 'Unlocked' : `Reach Level ${needed} to unlock`,
    };
  }

  const neededLevel = req.requiredLevel ?? world.startLevel;
  const requiredStars = req.requiredStars ?? 0;
  const starOk = (progress.totalStars ?? 0) >= requiredStars;
  const levelOk = safeUnlockedLevel >= neededLevel;
  const reqWorldOk =
    req.requiredWorldId !== undefined && progress.completedByWorld
      ? (progress.completedByWorld[req.requiredWorldId] ?? 0) >= LEVELS_PER_WORLD
      : false;
  const met = starOk && (levelOk || reqWorldOk);

  return {
    status,
    unlocked: met,
    playable: met,
    reason: met ? 'Unlocked' : req.summary,
  };
}

/**
 * Structural validator ensuring the 10-world roadmap stays contiguous, unique,
 * and never exposes unimplemented worlds as playable.
 */
export function validateWorldArchitecture(): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  if (WORLDS.length !== TOTAL_WORLDS) {
    errors.push(`Expected ${TOTAL_WORLDS} worlds, found ${WORLDS.length}`);
  }
  const seenIds = new Set<number>();
  let expectedStart = 1;
  for (const w of WORLDS) {
    if (seenIds.has(w.id)) errors.push(`Duplicate world ID: ${w.id}`);
    seenIds.add(w.id);
    if (w.startLevel !== expectedStart) {
      errors.push(`World ${w.id} startLevel ${w.startLevel} != expected ${expectedStart}`);
    }
    if (w.endLevel !== w.startLevel + LEVELS_PER_WORLD - 1) {
      errors.push(`World ${w.id} range ${w.startLevel}-${w.endLevel} is not ${LEVELS_PER_WORLD} levels`);
    }
    if (w.implemented && w.endLevel > IMPLEMENTED_LEVELS) {
      errors.push(`World ${w.id} marked implemented beyond IMPLEMENTED_LEVELS=${IMPLEMENTED_LEVELS}`);
    }
    if (!w.implemented && w.status === 'playable') {
      errors.push(`World ${w.id} cannot have status='playable' when implemented=false`);
    }
    if (w.implemented && w.status !== 'playable') {
      errors.push(`World ${w.id} is implemented=true but status='${w.status}'`);
    }
    if (w.board.minSize > w.board.maxSize || w.board.minSize < 4 || w.board.maxSize > 10) {
      errors.push(`World ${w.id} has invalid board size bounds ${w.board.minSize}-${w.board.maxSize}`);
    }
    for (const tutId of w.tutorial.tutorialLevelIds) {
      if (tutId < w.startLevel || tutId > w.endLevel) {
        errors.push(`World ${w.id} tutorial level ${tutId} outside ${w.startLevel}-${w.endLevel}`);
      }
    }
    if (!w.accent.primary || !w.accent.secondary || !w.name || !w.description) {
      errors.push(`World ${w.id} missing required identity/accent metadata`);
    }
    expectedStart = w.endLevel + 1;
  }
  if (expectedStart - 1 !== PLANNED_TOTAL_LEVELS) {
    errors.push(`World ranges end at ${expectedStart - 1} instead of ${PLANNED_TOTAL_LEVELS}`);
  }
  return { ok: errors.length === 0, errors };
}
