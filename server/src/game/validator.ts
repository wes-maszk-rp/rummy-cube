import { Tile, TileSet, TileColor } from '@rummy-cube/shared';

// ── Core set validation ──────────────────────────────────────────────────────

/**
 * A run: same color, consecutive numbers, 3+ tiles.
 * Uses positional inference: tile at index i with number n → start = n - i.
 * All non-joker tiles must agree on the same implied start.
 */
export function isValidRun(tiles: Tile[]): boolean {
  if (tiles.length < 3) return false;

  const nonJokers = tiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return false;

  const color = nonJokers[0].color;
  if (!nonJokers.every(t => t.color === color)) return false;

  let impliedStart: number | null = null;
  for (let i = 0; i < tiles.length; i++) {
    if (!tiles[i].isJoker) {
      const s = tiles[i].number - i;
      if (impliedStart === null) {
        impliedStart = s;
      } else if (impliedStart !== s) {
        return false;
      }
    }
  }

  if (impliedStart === null) return false;

  const endNumber = impliedStart + tiles.length - 1;
  return impliedStart >= 1 && endNumber <= 13;
}

/**
 * A group: same number, distinct colors, 3–4 tiles.
 */
export function isValidGroup(tiles: Tile[]): boolean {
  if (tiles.length < 3 || tiles.length > 4) return false;

  const nonJokers = tiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return false;

  const number = nonJokers[0].number;
  if (!nonJokers.every(t => t.number === number)) return false;

  const colors = nonJokers.map(t => t.color);
  if (new Set(colors).size !== colors.length) return false;

  return true;
}

export function isValidSet(tiles: Tile[]): boolean {
  if (tiles.length < 3) return false;
  return isValidRun(tiles) || isValidGroup(tiles);
}

export function isBoardValid(sets: TileSet[]): boolean {
  return sets.every(s => isValidSet(s.tiles));
}

// ── Points ───────────────────────────────────────────────────────────────────

export function tilePoints(tile: Tile): number {
  if (tile.isJoker) return tile.jokerRepresents?.number ?? 30;
  return tile.number;
}

export function setPoints(tiles: Tile[]): number {
  return tiles.reduce((sum, t) => sum + tilePoints(t), 0);
}

// ── Joker representation ─────────────────────────────────────────────────────

/**
 * Annotates jokers in a set with the tile they logically represent for display.
 */
export function computeJokerRepresentations(set: TileSet): TileSet {
  const { tiles } = set;

  if (isValidRun(tiles)) {
    const nonJoker = tiles.find(t => !t.isJoker)!;
    const startNumber = nonJoker.number - tiles.indexOf(nonJoker);
    const color = nonJoker.color;

    return {
      ...set,
      tiles: tiles.map((tile, i) =>
        tile.isJoker
          ? { ...tile, jokerRepresents: { color, number: startNumber + i } }
          : tile
      ),
    };
  }

  if (isValidGroup(tiles)) {
    const nonJokers = tiles.filter(t => !t.isJoker);
    const number = nonJokers[0].number;
    const usedColors = new Set(nonJokers.map(t => t.color));
    const available = (['red', 'blue', 'black', 'orange'] as TileColor[]).filter(
      c => !usedColors.has(c)
    );
    let ci = 0;
    return {
      ...set,
      tiles: tiles.map(tile =>
        tile.isJoker
          ? { ...tile, jokerRepresents: { color: available[ci++], number } }
          : tile
      ),
    };
  }

  return set;
}

export function computeBoardJokerRepresentations(sets: TileSet[]): TileSet[] {
  return sets.map(computeJokerRepresentations);
}

// ── Initial meld hint ────────────────────────────────────────────────────────

/**
 * Returns tile IDs that could form a valid initial meld (30+ pts) or null if none found.
 */
export function findInitialMeldHint(hand: Tile[]): string[] | null {
  const candidates = findCandidateSets(hand);
  const combo = findMeldCombo(candidates);
  if (!combo) return null;
  return combo.flatMap(set => set.map(t => t.id));
}

function findCandidateSets(pool: Tile[]): Tile[][] {
  const results: Tile[][] = [];
  const jokers = pool.filter(t => t.isJoker);
  const nonJokers = pool.filter(t => !t.isJoker);

  // Groups: group by number, pick distinct colors
  const byNumber = new Map<number, Map<TileColor, Tile>>();
  for (const t of nonJokers) {
    if (!byNumber.has(t.number)) byNumber.set(t.number, new Map());
    const m = byNumber.get(t.number)!;
    if (!m.has(t.color)) m.set(t.color, t);
  }

  for (const colorMap of byNumber.values()) {
    const uniq = [...colorMap.values()];
    for (let size = 3; size <= Math.min(4, uniq.length + jokers.length); size++) {
      const tilesNeeded = size;
      const jokersNeeded = Math.max(0, tilesNeeded - uniq.length);
      if (jokersNeeded > jokers.length) continue;
      const base = uniq.slice(0, Math.min(uniq.length, tilesNeeded - jokersNeeded));
      results.push([...base, ...jokers.slice(0, jokersNeeded)]);
    }
  }

  // Runs: per color, find consecutive sequences (with jokers filling gaps)
  const byColor = new Map<TileColor, Tile[]>();
  for (const t of nonJokers) {
    if (!byColor.has(t.color)) byColor.set(t.color, []);
    byColor.get(t.color)!.push(t);
  }

  for (const colorTiles of byColor.values()) {
    // Deduplicate numbers (take first encountered)
    const seen = new Set<number>();
    const deduped = colorTiles
      .sort((a, b) => a.number - b.number)
      .filter(t => { if (seen.has(t.number)) return false; seen.add(t.number); return true; });

    for (let start = 0; start < deduped.length; start++) {
      const run: Tile[] = [deduped[start]];
      let prevNum = deduped[start].number;
      let jokersUsed = 0;

      for (let end = start + 1; end < deduped.length; end++) {
        const gap = deduped[end].number - prevNum - 1;
        if (gap > jokers.length - jokersUsed) break;

        // Insert jokers to fill the gap
        for (let g = 0; g < gap; g++) run.push(jokers[jokersUsed++]);
        run.push(deduped[end]);
        prevNum = deduped[end].number;

        if (run.length >= 3) results.push([...run]);
      }

      // Try extending left with a joker (e.g. hand has 4,5,6 → joker = 3)
      if (jokers.length > jokersUsed && deduped[start].number > 1) {
        const extendedLeft = [jokers[jokersUsed], ...run];
        if (extendedLeft.length >= 3 && isValidRun(extendedLeft)) {
          results.push(extendedLeft);
        }
      }
    }
  }

  return results;
}

function findMeldCombo(candidates: Tile[][]): Tile[][] | null {
  function search(
    idx: number,
    usedIds: Set<string>,
    current: Tile[][],
    points: number
  ): Tile[][] | null {
    if (points >= 30) return current;
    if (idx >= candidates.length) return null;

    for (let i = idx; i < candidates.length; i++) {
      const set = candidates[i];
      if (set.some(t => usedIds.has(t.id))) continue;

      const newUsed = new Set([...usedIds, ...set.map(t => t.id)]);
      const result = search(
        i + 1,
        newUsed,
        [...current, set],
        points + setPoints(set)
      );
      if (result) return result;
    }
    return null;
  }

  return search(0, new Set(), [], 0);
}
