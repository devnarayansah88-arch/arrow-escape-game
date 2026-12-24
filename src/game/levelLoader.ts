import { cloneLevelDef } from './boardRules';
import { LevelDef } from './types';
import {
  getWorldById,
  getWorldForLevel,
  IMPLEMENTED_LEVELS,
  PLANNED_TOTAL_LEVELS,
  TOTAL_WORLDS,
} from './worlds';

export type ChunkKey =
  | 'p1_20'
  | 'p21_50'
  | 'p51_80'
  | 'p81_100'
  | 'w3'
  | 'w4'
  | 'w5'
  | 'w6'
  | 'w7'
  | 'w8'
  | 'w9'
  | 'w10';

type ChunkLoaderFn = () => Promise<LevelDef[]>;

interface ChunkRegistryEntry {
  worldId: number;
  startLevel: number;
  endLevel: number;
  implemented: boolean;
  load: ChunkLoaderFn | null;
}

const CHUNK_REGISTRY: Record<ChunkKey, ChunkRegistryEntry> = {
  p1_20: {
    worldId: 1,
    startLevel: 1,
    endLevel: 20,
    implemented: true,
    load: async () => {
      const mod = await import('./prototypes/levels1to20');
      return mod.PROTOTYPE_LEVELS_1_TO_20.map((entry) => {
        const def = cloneLevelDef(entry.level);
        return { ...def, worldId: 1, minMoves: def.arrowCount };
      });
    },
  },
  p21_50: {
    worldId: 1,
    startLevel: 21,
    endLevel: 50,
    implemented: true,
    load: async () => {
      const mod = await import('./prototypes/levels21to50');
      return mod.PROTOTYPE_LEVELS_21_TO_50.map((entry) => {
        const def = cloneLevelDef(entry.level);
        return { ...def, worldId: 1, minMoves: def.arrowCount };
      });
    },
  },
  p51_80: {
    worldId: 2,
    startLevel: 51,
    endLevel: 80,
    implemented: true,
    load: async () => {
      const mod = await import('./prototypes/levels51to80');
      return mod.PROTOTYPE_LEVELS_51_TO_80.map((entry) => {
        const def = cloneLevelDef(entry.level);
        return { ...def, worldId: 2, minMoves: def.arrowCount };
      });
    },
  },
  p81_100: {
    worldId: 2,
    startLevel: 81,
    endLevel: 100,
    implemented: true,
    load: async () => {
      const mod = await import('./levels');
      const defs: LevelDef[] = [];
      for (let id = 81; id <= 100; id++) {
        // Keep exact LevelDef shape from getLevel(81..100) without appending extra fields
        defs.push(mod.getLevel(id));
      }
      return defs;
    },
  },
  w3: {
    worldId: 3,
    startLevel: 101,
    endLevel: 150,
    implemented: true,
    load: async () => {
      const mod = await import('./worlds/world3');
      return mod.WORLD_3_LEVELS.map((lvl) => cloneLevelDef(lvl));
    },
  },
  // Future world slots (Stages 3+): registered without dynamic imports until content is verified
  w4: { worldId: 4, startLevel: 151, endLevel: 200, implemented: false, load: null },
  w5: { worldId: 5, startLevel: 201, endLevel: 250, implemented: false, load: null },
  w6: { worldId: 6, startLevel: 251, endLevel: 300, implemented: false, load: null },
  w7: { worldId: 7, startLevel: 301, endLevel: 350, implemented: false, load: null },
  w8: { worldId: 8, startLevel: 351, endLevel: 400, implemented: false, load: null },
  w9: { worldId: 9, startLevel: 401, endLevel: 450, implemented: false, load: null },
  w10: { worldId: 10, startLevel: 451, endLevel: 500, implemented: false, load: null },
};

const WORLD_CHUNKS: Record<number, ChunkKey[]> = {
  1: ['p1_20', 'p21_50'],
  2: ['p51_80', 'p81_100'],
  3: ['w3'],
  4: ['w4'],
  5: ['w5'],
  6: ['w6'],
  7: ['w7'],
  8: ['w8'],
  9: ['w9'],
  10: ['w10'],
};

const levelCache = new Map<number, LevelDef>();
const loadedChunks = new Set<ChunkKey>();
const loadingChunks = new Map<ChunkKey, Promise<void>>();

function isValidPlannedLevelId(id: number): boolean {
  return Number.isInteger(id) && id >= 1 && id <= PLANNED_TOTAL_LEVELS;
}

export function getChunkKeyForLevel(id: number): ChunkKey | null {
  if (!isValidPlannedLevelId(id)) return null;
  if (id <= 20) return 'p1_20';
  if (id <= 50) return 'p21_50';
  if (id <= 80) return 'p51_80';
  if (id <= 100) return 'p81_100';
  const world = getWorldForLevel(id);
  const key = `w${world.id}` as ChunkKey;
  return key in CHUNK_REGISTRY ? key : null;
}

export function isLevelImplemented(id: number): boolean {
  return Number.isInteger(id) && id >= 1 && id <= IMPLEMENTED_LEVELS;
}

export function isChunkLoaded(key: ChunkKey): boolean {
  return loadedChunks.has(key);
}

export function isWorldLoaded(worldId: number): boolean {
  if (!Number.isInteger(worldId) || worldId < 1 || worldId > TOTAL_WORLDS) return false;
  const keys = WORLD_CHUNKS[worldId];
  if (!keys || keys.length === 0) return false;
  return keys.every((k) => CHUNK_REGISTRY[k].implemented && loadedChunks.has(k));
}

export function getLoadedChunkKeys(): ChunkKey[] {
  return Array.from(loadedChunks);
}

async function ensureChunkLoaded(key: ChunkKey): Promise<void> {
  if (loadedChunks.has(key)) return;

  const entry = CHUNK_REGISTRY[key];
  if (!entry || !entry.implemented || !entry.load) {
    const world = getWorldById(entry?.worldId ?? 1);
    throw new Error(
      `World ${world.id}: ${world.name} (Levels ${entry?.startLevel ?? '?'}–${entry?.endLevel ?? '?'}) is not yet available.`
    );
  }

  const inflight = loadingChunks.get(key);
  if (inflight) {
    await inflight;
    return;
  }

  const promise = entry
    .load()
    .then((defs) => {
      for (const def of defs) {
        if (def && Number.isInteger(def.id)) {
          levelCache.set(def.id, cloneLevelDef(def));
        }
      }
      loadedChunks.add(key);
    })
    .finally(() => {
      loadingChunks.delete(key);
    });

  loadingChunks.set(key, promise);
  await promise;
}

/**
 * Preloads the specific chunk holding `levelId` without loading unused worlds.
 * Gracefully no-ops for invalid or not-yet-implemented level IDs.
 */
export async function preloadLevelChunk(levelId: number): Promise<void> {
  if (!isLevelImplemented(levelId)) return;
  const key = getChunkKeyForLevel(levelId);
  if (!key || !CHUNK_REGISTRY[key].implemented) return;
  await ensureChunkLoaded(key);
}

/**
 * Lazy-loads world data chunk(s) only when requested so initial startup stays fast.
 * Gracefully no-ops for invalid or upcoming/future unimplemented worlds.
 */
export async function preloadWorld(worldId: number): Promise<void> {
  if (!Number.isInteger(worldId) || worldId < 1 || worldId > TOTAL_WORLDS) return;
  const world = getWorldById(worldId);
  if (!world.implemented) return;
  const keys = WORLD_CHUNKS[worldId] ?? [];
  await Promise.all(
    keys
      .filter((k) => CHUNK_REGISTRY[k]?.implemented)
      .map((k) => ensureChunkLoaded(k))
  );
}

/**
 * Synchronous level getter for already-loaded lazy chunks (returns independent clone).
 * Returns null for invalid, unavailable, or not-yet-loaded level IDs.
 */
export function getCachedLevel(id: number): LevelDef | null {
  if (!isLevelImplemented(id)) return null;
  const found = levelCache.get(id);
  return found ? cloneLevelDef(found) : null;
}

/**
 * Async safe loader that ensures the target level chunk is loaded before returning
 * an independent mutable-safe clone. Rejects cleanly for invalid or unavailable IDs.
 */
export async function loadLevel(id: number): Promise<LevelDef> {
  if (!isValidPlannedLevelId(id)) {
    throw new Error(`Invalid level ID: ${String(id)}. Expected an integer between 1 and ${PLANNED_TOTAL_LEVELS}.`);
  }
  if (!isLevelImplemented(id)) {
    const world = getWorldForLevel(id);
    throw new Error(
      `Level ${id} is not available yet (World ${world.id}: ${world.name} is ${world.status}).`
    );
  }
  const key = getChunkKeyForLevel(id);
  if (!key) {
    throw new Error(`No chunk registered for level ${id}.`);
  }
  await ensureChunkLoaded(key);
  const loaded = getCachedLevel(id);
  if (!loaded) {
    const world = getWorldForLevel(id);
    throw new Error(`Level ${id} failed to load from World ${world.id}: ${world.name}.`);
  }
  return loaded;
}
