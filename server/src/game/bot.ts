import { v4 as uuid } from 'uuid';
import { Tile, TileSet, TileColor } from '@rummy-cube/shared';
import { GameEngine } from './engine';
import { isValidSet, isValidRun, isValidGroup, setPoints } from './validator';

const BOT_NAMES = ['RoboCube', 'TileBot', 'CubeMaster', 'SetFinder', 'RunnerBot', 'GroupieAI'];

export function createBotId(): string {
  return `bot-${uuid()}`;
}

export function createBotName(existingNames: string[]): string {
  const available = BOT_NAMES.filter(n => !existingNames.includes(n));
  return available.length > 0
    ? available[Math.floor(Math.random() * available.length)]
    : `Bot${Math.floor(Math.random() * 1000)}`;
}

/**
 * The bot AI that plays Rummy Cube.
 * Called when it's the bot's turn.
 */
export function computeBotMove(
  hand: Tile[],
  board: TileSet[],
  hasInitialMeld: boolean
): TileSet[] {
  // Strategy:
  // 1. If no initial meld yet, try to play sets from hand totaling 30+ points
  // 2. If has initial meld, try to:
  //    a. Play complete sets from hand
  //    b. Extend existing board sets with tiles from hand

  if (!hasInitialMeld) {
    return computeInitialMeld(hand, board);
  }

  return computeRegularMove(hand, board);
}

function computeInitialMeld(hand: Tile[], board: TileSet[]): TileSet[] {
  // Find combinations of sets from hand that total 30+ points
  const candidateSets = findAllValidSets(hand);
  const meldCombo = findMeldCombo(candidateSets, 30);

  if (!meldCombo) {
    // Can't make initial meld - return original board (will trigger auto-draw)
    return board;
  }

  // Create new sets from the meld with positions
  let nextRow = findNextAvailableRow(board);
  const newSets: TileSet[] = meldCombo.map((tiles, i) => ({
    id: uuid(),
    tiles,
    position: { row: nextRow + i * 2, col: 2 },
  }));

  return [...board, ...newSets];
}

function computeRegularMove(hand: Tile[], board: TileSet[]): TileSet[] {
  let currentBoard = deepCopyBoard(board);
  let remainingHand = [...hand];
  let madeProgress = true;

  // Keep trying to play tiles until we can't make progress
  while (madeProgress && remainingHand.length > 0) {
    madeProgress = false;

    // Try to play complete sets from hand
    const handSets = findAllValidSets(remainingHand);
    if (handSets.length > 0) {
      // Play the highest-point set
      handSets.sort((a, b) => setPoints(b) - setPoints(a));
      const bestSet = handSets[0];

      const nextRow = findNextAvailableRow(currentBoard);
      currentBoard.push({ id: uuid(), tiles: bestSet, position: { row: nextRow, col: 2 } });
      remainingHand = remainingHand.filter(t => !bestSet.some(s => s.id === t.id));
      madeProgress = true;
      continue;
    }

    // Try to extend existing sets
    for (let i = 0; i < currentBoard.length && !madeProgress; i++) {
      const set = currentBoard[i];

      // Try adding tiles to runs
      if (isValidRun(set.tiles)) {
        const extended = tryExtendRun(set.tiles, remainingHand);
        if (extended) {
          currentBoard[i] = { ...set, tiles: extended.newTiles };
          remainingHand = remainingHand.filter(t => t.id !== extended.addedTile.id);
          madeProgress = true;
          break;
        }
      }

      // Try adding tiles to groups (if not already 4 tiles)
      if (isValidGroup(set.tiles) && set.tiles.length < 4) {
        const extended = tryExtendGroup(set.tiles, remainingHand);
        if (extended) {
          currentBoard[i] = { ...set, tiles: extended.newTiles };
          remainingHand = remainingHand.filter(t => t.id !== extended.addedTile.id);
          madeProgress = true;
          break;
        }
      }
    }
  }

  // If we didn't play any tiles, return original board
  const originalTileCount = board.flatMap(s => s.tiles).length;
  const newTileCount = currentBoard.flatMap(s => s.tiles).length;

  if (newTileCount === originalTileCount) {
    return board;
  }

  return currentBoard;
}

function findAllValidSets(tiles: Tile[]): Tile[][] {
  const results: Tile[][] = [];
  const jokers = tiles.filter(t => t.isJoker);
  const nonJokers = tiles.filter(t => !t.isJoker);

  // Find groups (same number, different colors)
  const byNumber = new Map<number, Map<TileColor, Tile>>();
  for (const t of nonJokers) {
    if (!byNumber.has(t.number)) byNumber.set(t.number, new Map());
    const m = byNumber.get(t.number)!;
    if (!m.has(t.color)) m.set(t.color, t);
  }

  for (const colorMap of byNumber.values()) {
    const uniq = [...colorMap.values()];
    // Try sizes 3 and 4
    for (let size = 3; size <= Math.min(4, uniq.length + jokers.length); size++) {
      const tilesNeeded = size;
      const jokersNeeded = Math.max(0, tilesNeeded - uniq.length);
      if (jokersNeeded > jokers.length) continue;
      const base = uniq.slice(0, Math.min(uniq.length, tilesNeeded - jokersNeeded));
      if (base.length + jokersNeeded >= 3) {
        results.push([...base, ...jokers.slice(0, jokersNeeded)]);
      }
    }
  }

  // Find runs (same color, consecutive numbers)
  const byColor = new Map<TileColor, Tile[]>();
  for (const t of nonJokers) {
    if (!byColor.has(t.color)) byColor.set(t.color, []);
    byColor.get(t.color)!.push(t);
  }

  for (const colorTiles of byColor.values()) {
    const seen = new Set<number>();
    const sorted = colorTiles
      .sort((a, b) => a.number - b.number)
      .filter(t => { if (seen.has(t.number)) return false; seen.add(t.number); return true; });

    // Find all consecutive runs of length 3+
    for (let start = 0; start < sorted.length; start++) {
      const run: Tile[] = [sorted[start]];
      let jokersUsed = 0;

      for (let end = start + 1; end < sorted.length; end++) {
        const gap = sorted[end].number - sorted[end - 1].number - 1;

        // If gap is too large even with jokers, break
        if (gap > jokers.length - jokersUsed) {
          // But first save the current run if valid
          if (run.length >= 3) results.push([...run]);
          break;
        }

        // Fill gap with jokers
        for (let g = 0; g < gap; g++) {
          run.push(jokers[jokersUsed++]);
        }
        run.push(sorted[end]);

        if (run.length >= 3) {
          results.push([...run]);
        }
      }

      // Save final run if valid and not already saved
      if (run.length >= 3 && !results.some(r =>
        r.length === run.length && r.every((t, i) => t.id === run[i].id)
      )) {
        results.push([...run]);
      }
    }
  }

  return results;
}

function findMeldCombo(candidates: Tile[][], minPoints: number): Tile[][] | null {
  function search(
    idx: number,
    usedIds: Set<string>,
    current: Tile[][],
    points: number
  ): Tile[][] | null {
    if (points >= minPoints) return current;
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

  // Sort by points descending to find high-value sets first
  const sorted = [...candidates].sort((a, b) => setPoints(b) - setPoints(a));
  return search(0, new Set(), [], 0);
}

function tryExtendRun(
  runTiles: Tile[],
  hand: Tile[]
): { newTiles: Tile[]; addedTile: Tile } | null {
  const nonJokers = runTiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return null;

  const color = nonJokers[0].color;
  const numbers = nonJokers.map(t => t.number).sort((a, b) => a - b);
  const minNum = numbers[0];
  const maxNum = numbers[numbers.length - 1];

  // Infer actual range accounting for jokers
  const startNum = minNum - runTiles.indexOf(nonJokers[0]);
  const endNum = startNum + runTiles.length - 1;

  // Try to add tile before the run
  if (startNum > 1) {
    const needed = startNum - 1;
    const candidate = hand.find(t => !t.isJoker && t.color === color && t.number === needed);
    if (candidate) {
      return { newTiles: [candidate, ...runTiles], addedTile: candidate };
    }
  }

  // Try to add tile after the run
  if (endNum < 13) {
    const needed = endNum + 1;
    const candidate = hand.find(t => !t.isJoker && t.color === color && t.number === needed);
    if (candidate) {
      return { newTiles: [...runTiles, candidate], addedTile: candidate };
    }
  }

  return null;
}

function tryExtendGroup(
  groupTiles: Tile[],
  hand: Tile[]
): { newTiles: Tile[]; addedTile: Tile } | null {
  const nonJokers = groupTiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return null;

  const number = nonJokers[0].number;
  const usedColors = new Set(nonJokers.map(t => t.color));

  // Find a tile with same number but different color
  const candidate = hand.find(t =>
    !t.isJoker &&
    t.number === number &&
    !usedColors.has(t.color)
  );

  if (candidate) {
    return { newTiles: [...groupTiles, candidate], addedTile: candidate };
  }

  return null;
}

function deepCopyBoard(board: TileSet[]): TileSet[] {
  return board.map(s => ({ ...s, tiles: s.tiles.map(t => ({ ...t })) }));
}

function findNextAvailableRow(board: TileSet[]): number {
  let maxRow = 0;
  for (const set of board) {
    if (set.position && set.position.row > maxRow) {
      maxRow = set.position.row;
    }
  }
  return maxRow + 2;
}

/**
 * Schedule the bot to make a move after a delay.
 */
export function scheduleBotTurn(
  engine: GameEngine,
  botId: string,
  onComplete: () => void,
  delayMs = 15000
): NodeJS.Timeout {
  return setTimeout(() => {
    const player = engine.getPlayer(botId);
    if (!player) return;

    const hand = engine.getPlayerHand(botId);
    const state = engine.toPublicState();

    // Only play if it's still this bot's turn
    const currentPlayer = state.players[state.currentPlayerIndex];
    if (currentPlayer?.id !== botId || state.phase !== 'playing') return;

    const playerInfo = state.players.find(p => p.id === botId);
    const hasInitialMeld = playerInfo?.hasInitialMeld ?? false;

    const proposedBoard = computeBotMove(hand, state.board, hasInitialMeld);
    engine.submitTurn(botId, proposedBoard);

    onComplete();
  }, delayMs);
}
