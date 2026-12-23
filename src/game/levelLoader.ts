import { getLevel } from './levels';
import { LevelDef } from './types';
import { getWorldForLevel, IMPLEMENTED_LEVELS } from './worlds';

const worldCache = new Map<number, Map<number, LevelDef>>();
const loadingPromises = new Map<number, Promise<Map<number, LevelDef>>>();

export function isLevelImplemented(id: number): boolean {
  return id >= 1 && id <= IMPLEMENTED_LEVELS;
}

export function isWorldLoaded(worldId: number): boolean {
  if (worldId === 1 || worldId === 2) return true;
  return worldCache.has(worldId);
}

/** Lazy-loads world data chunk only when requested so initial startup stays fast. */
export async function preloadWorld(worldId: number): Promise<void> {
  if (worldId === 1 || worldId === 2) return;
  if (worldCache.has(worldId)) return;

  const existing = loadingPromises.get(worldId);
  if (existing) {
    await existing;
    return;
  }

  let promise: Promise<Map<number, LevelDef>>;
  if (worldId === 3) {
    promise = import('./worlds/world3').then((mod) => {
      const map = new Map<number, LevelDef>();
      for (const lvl of mod.WORLD_3_LEVELS) {
        map.set(lvl.id, lvl);
      }
      worldCache.set(3, map);
      loadingPromises.delete(3);
      return map;
    });
  } else {
    return;
  }

  loadingPromises.set(worldId, promise);
  await promise;
}

/** Synchronous level getter for Worlds 1–2 and already-loaded lazy worlds. */
export function getCachedLevel(id: number): LevelDef | null {
  const safeId = Math.max(1, Math.min(IMPLEMENTED_LEVELS, Math.floor(id)));
  if (safeId <= 100) {
    const base = getLevel(safeId);
    return {
      ...base,
      worldId: safeId <= 50 ? 1 : 2,
      minMoves: base.arrowCount,
    };
  }
  const world = getWorldForLevel(safeId);
  const map = worldCache.get(world.id);
  return map?.get(safeId) ?? null;
}

/** Async safe loader that ensures the target world chunk is loaded before returning. */
export async function loadLevel(id: number): Promise<LevelDef> {
  const safeId = Math.max(1, Math.min(IMPLEMENTED_LEVELS, Math.floor(id)));
  if (safeId <= 100) {
    return getCachedLevel(safeId)!;
  }
  const world = getWorldForLevel(safeId);
  await preloadWorld(world.id);
  const loaded = getCachedLevel(safeId);
  if (!loaded) {
    throw new Error(`Level ${safeId} is not available in World ${world.id}`);
  }
  return loaded;
}
