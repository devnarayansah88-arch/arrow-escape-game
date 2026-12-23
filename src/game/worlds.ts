export const PLANNED_TOTAL_LEVELS = 500;
export const IMPLEMENTED_LEVELS = 150;
export const LEVELS_PER_WORLD = 50;

export interface WorldDef {
  id: number; // 1..10
  name: string;
  subtitle: string;
  startLevel: number;
  endLevel: number;
  implemented: boolean;
  difficultyLabel: string;
  gridRange: string;
}

export const WORLDS: WorldDef[] = [
  {
    id: 1,
    name: 'Training Grounds',
    subtitle: 'Learn blocking rays, chains & clean escapes',
    startLevel: 1,
    endLevel: 50,
    implemented: true,
    difficultyLabel: 'Easy–Hard',
    gridRange: '4×4–6×6',
  },
  {
    id: 2,
    name: 'Arrow Valley',
    subtitle: 'Deeper locks & wider tactical boards',
    startLevel: 51,
    endLevel: 100,
    implemented: true,
    difficultyLabel: 'Hard–Expert',
    gridRange: '6×6–10×10',
  },
  {
    id: 3,
    name: 'Mind Maze',
    subtitle: 'Very hard interlocking chains & tight openings',
    startLevel: 101,
    endLevel: 150,
    implemented: true,
    difficultyLabel: 'Very Hard',
    gridRange: '7×7–10×10',
  },
  {
    id: 4,
    name: 'Logic Storm',
    subtitle: 'Coming soon — Batch 2',
    startLevel: 151,
    endLevel: 200,
    implemented: false,
    difficultyLabel: 'Very Hard',
    gridRange: '8×8–10×10',
  },
  {
    id: 5,
    name: 'Master Grid',
    subtitle: 'Coming soon — Batch 3',
    startLevel: 201,
    endLevel: 250,
    implemented: false,
    difficultyLabel: 'Master',
    gridRange: '8×8–10×10',
  },
  {
    id: 6,
    name: 'Shadow Paths',
    subtitle: 'Coming soon — Batch 4',
    startLevel: 251,
    endLevel: 300,
    implemented: false,
    difficultyLabel: 'Master',
    gridRange: '8×8–10×10',
  },
  {
    id: 7,
    name: 'Brain Crusher',
    subtitle: 'Coming soon — Batch 5',
    startLevel: 301,
    endLevel: 350,
    implemented: false,
    difficultyLabel: 'Extreme',
    gridRange: '9×9–10×10',
  },
  {
    id: 8,
    name: 'Impossible Zone',
    subtitle: 'Coming soon — Batch 6',
    startLevel: 351,
    endLevel: 400,
    implemented: false,
    difficultyLabel: 'Extreme',
    gridRange: '9×9–10×10',
  },
  {
    id: 9,
    name: 'Grandmaster Arena',
    subtitle: 'Coming soon — Batch 7',
    startLevel: 401,
    endLevel: 450,
    implemented: false,
    difficultyLabel: 'Grandmaster',
    gridRange: '9×9–10×10',
  },
  {
    id: 10,
    name: "Legend's Trial",
    subtitle: 'Coming soon — Batch 8',
    startLevel: 451,
    endLevel: 500,
    implemented: false,
    difficultyLabel: 'Legend',
    gridRange: '10×10',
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
