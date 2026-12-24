import { CoinTransaction, SaveData } from './types';

export const HINT_COST = 25;
export const REVIVE_COST = 50;
export const REWARDED_COIN_BONUS = 25;
export const THREE_STAR_BONUS = 15;
export const CONFIRM_EXPENSIVE_THRESHOLD = 250;
export const MAX_TRANSACTIONS = 50;
export const MAX_CLAIMED_KEYS = 160;

export interface EconomyResult {
  ok: boolean;
  nextSave: SaveData;
  amount: number;
  reason?: 'invalid_amount' | 'duplicate_claim' | 'insufficient_balance' | 'already_owned' | 'validation_failed';
}

function makeTxId(ts: number, source: string, salt: number): string {
  return `${ts.toString(36)}-${source.slice(0, 8)}-${salt.toString(36)}`;
}

export function appendTransaction(
  prev: SaveData,
  tx: Omit<CoinTransaction, 'id'>
): CoinTransaction[] {
  const existing = prev.transactions ?? [];
  const next: CoinTransaction = {
    ...tx,
    id: makeTxId(tx.ts, tx.source, existing.length + Math.floor(tx.amount)),
  };
  return [next, ...existing].slice(0, MAX_TRANSACTIONS);
}

export function recordClaimedKey(prev: SaveData, key: string): string[] {
  const existing = prev.claimedRewardKeys ?? [];
  if (existing.includes(key)) return existing;
  return [key, ...existing].slice(0, MAX_CLAIMED_KEYS);
}

export function hasClaimedKey(save: SaveData, key: string): boolean {
  return (save.claimedRewardKeys ?? []).includes(key);
}

/**
 * Pure atomic coin grant with bounded transaction log and optional idempotency key.
 * Prevents zero/negative grants and duplicate reward claims.
 */
export function earnCoins(
  prev: SaveData,
  opts: {
    amount: number;
    source: string;
    label: string;
    idempotencyKey?: string;
    ts?: number;
  }
): EconomyResult {
  const amount = Math.floor(opts.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'invalid_amount' };
  }
  if (opts.idempotencyKey && hasClaimedKey(prev, opts.idempotencyKey)) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'duplicate_claim' };
  }

  const ts = opts.ts ?? Date.now();
  const nextSave: SaveData = {
    ...prev,
    coins: Math.max(0, prev.coins) + amount,
    totalCoinsEarned: Math.max(prev.coins, prev.totalCoinsEarned ?? 0) + amount,
    transactions: appendTransaction(prev, {
      ts,
      type: 'earn',
      amount,
      source: opts.source,
      label: opts.label,
    }),
    claimedRewardKeys: opts.idempotencyKey
      ? recordClaimedKey(prev, opts.idempotencyKey)
      : prev.claimedRewardKeys ?? [],
  };

  return { ok: true, nextSave, amount };
}

/**
 * Pure atomic coin deduction. Validates precondition before charging so failed unlocks
 * never deduct coins, and guarantees balance can never go negative.
 */
export function spendCoins(
  prev: SaveData,
  opts: {
    amount: number;
    source: string;
    label: string;
    validate?: (save: SaveData) => boolean;
    ts?: number;
  }
): EconomyResult {
  const amount = Math.floor(opts.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'invalid_amount' };
  }
  if (opts.validate && !opts.validate(prev)) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'validation_failed' };
  }
  if (prev.coins < amount) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'insufficient_balance' };
  }

  const ts = opts.ts ?? Date.now();
  const nextSave: SaveData = {
    ...prev,
    coins: prev.coins - amount,
    transactions: appendTransaction(prev, {
      ts,
      type: 'spend',
      amount,
      source: opts.source,
      label: opts.label,
    }),
  };

  return { ok: true, nextSave, amount };
}

/**
 * Atomic unlock + equip purchase for themes or arrow skins.
 * Never charges coins if already owned or if cost validation fails.
 */
export function purchaseCosmetic(
  prev: SaveData,
  opts: {
    kind: 'theme' | 'skin';
    itemId: string;
    cost: number;
    label: string;
    ts?: number;
  }
): EconomyResult {
  const ownedList =
    opts.kind === 'theme'
      ? prev.unlockedThemes
      : prev.unlockedSkins ?? ['classic'];

  if (ownedList.includes(opts.itemId)) {
    return { ok: false, nextSave: prev, amount: 0, reason: 'already_owned' };
  }

  const cost = Math.floor(opts.cost);
  if (cost === 0) {
    const nextSave: SaveData =
      opts.kind === 'theme'
        ? {
            ...prev,
            unlockedThemes: Array.from(new Set([...prev.unlockedThemes, opts.itemId])),
            activeThemeId: opts.itemId,
          }
        : {
            ...prev,
            unlockedSkins: Array.from(new Set([...ownedList, opts.itemId])),
            activeSkinId: opts.itemId,
          };
    return { ok: true, nextSave, amount: 0 };
  }

  const spend = spendCoins(prev, {
    amount: cost,
    source: opts.kind === 'theme' ? 'theme_unlock' : 'skin_unlock',
    label: opts.label,
    validate: (s) =>
      opts.kind === 'theme'
        ? !s.unlockedThemes.includes(opts.itemId)
        : !(s.unlockedSkins ?? ['classic']).includes(opts.itemId),
    ts: opts.ts,
  });

  if (!spend.ok) return spend;

  const nextSave: SaveData =
    opts.kind === 'theme'
      ? {
          ...spend.nextSave,
          unlockedThemes: Array.from(new Set([...spend.nextSave.unlockedThemes, opts.itemId])),
          activeThemeId: opts.itemId,
        }
      : {
          ...spend.nextSave,
          unlockedSkins: Array.from(new Set([...(spend.nextSave.unlockedSkins ?? ['classic']), opts.itemId])),
          activeSkinId: opts.itemId,
        };

  return { ok: true, nextSave, amount: cost };
}

export function getRecentTransactions(save: SaveData, limit = 25): CoinTransaction[] {
  return (save.transactions ?? []).slice(0, limit);
}

export function isExpensivePurchase(cost: number): boolean {
  return cost >= CONFIRM_EXPENSIVE_THRESHOLD;
}
