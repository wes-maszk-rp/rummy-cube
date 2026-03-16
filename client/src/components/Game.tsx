import { useState, useEffect, useCallback, useRef } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragStartEvent,
  DragOverlay,
  closestCenter,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { arrayMove } from '@dnd-kit/sortable';
import { v4 as uuid } from 'uuid';
import { Tile, TileSet } from '@rummy-cube/shared';
import { useGameStore, applySortMode, SetPosition, initializePositions, SortMode } from '../store/gameStore';
import socket from '../socket';
import Board from './Board';
import Hand from './Hand';
import Timer from './Timer';
import Chat from './Chat';
import TileComponent from './TileComponent';
import { playTurnStartSound, playTilePlaceSound, playWinSound, playLoseSound } from '../utils/sounds';

// ── Helpers ───────────────────────────────────────────────────────────────────

function findContainerOfTile(
  tileId: string,
  board: TileSet[],
  hand: Tile[]
): { type: 'set'; setId: string } | { type: 'hand' } | null {
  if (hand.some(t => t.id === tileId)) return { type: 'hand' };
  for (const set of board) {
    if (set.tiles.some(t => t.id === tileId)) return { type: 'set', setId: set.id };
  }
  return null;
}

function removeTileFromBoard(board: TileSet[], tileId: string): [TileSet[], Tile | null, string | null] {
  let removed: Tile | null = null;
  let fromSetId: string | null = null;
  const next = board.map(set => {
    const idx = set.tiles.findIndex(t => t.id === tileId);
    if (idx === -1) return set;
    removed = set.tiles[idx];
    fromSetId = set.id;
    return { ...set, tiles: set.tiles.filter(t => t.id !== tileId) };
  });
  return [next.filter(s => s.tiles.length > 0), removed, fromSetId];
}

function removeTileFromHand(hand: Tile[], tileId: string): [Tile[], Tile | null] {
  const idx = hand.findIndex(t => t.id === tileId);
  if (idx === -1) return [hand, null];
  const removed = hand[idx];
  return [hand.filter(t => t.id !== tileId), removed];
}

// ── Set validation ─────────────────────────────────────────────────────────────

const COLORS = ['red', 'blue', 'black', 'orange'] as const;

function isValidRun(tiles: Tile[]): boolean {
  if (tiles.length < 3) return false;
  const jokers = tiles.filter(t => t.isJoker);
  const nonJokers = tiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return jokers.length >= 3;

  const color = nonJokers[0].color;
  if (!nonJokers.every(t => t.color === color)) return false;

  const sorted = [...nonJokers].sort((a, b) => a.number - b.number);
  let jokersLeft = jokers.length;
  let expected = sorted[0].number;

  for (const tile of sorted) {
    const gap = tile.number - expected;
    if (gap > jokersLeft) return false;
    jokersLeft -= gap;
    expected = tile.number + 1;
  }
  return true;
}

function isValidGroup(tiles: Tile[]): boolean {
  if (tiles.length < 3 || tiles.length > 4) return false;
  const nonJokers = tiles.filter(t => !t.isJoker);
  if (nonJokers.length === 0) return tiles.length >= 3;

  const number = nonJokers[0].number;
  if (!nonJokers.every(t => t.number === number)) return false;

  const colors = new Set(nonJokers.map(t => t.color));
  return colors.size === nonJokers.length;
}

function isValidSet(tiles: Tile[]): boolean {
  return isValidRun(tiles) || isValidGroup(tiles);
}

function getInvalidSetIds(sets: TileSet[]): Set<string> {
  const invalid = new Set<string>();
  for (const set of sets) {
    if (!isValidSet(set.tiles)) {
      invalid.add(set.id);
    }
  }
  return invalid;
}

// Find set that a cell is adjacent to or inside of (same row, within 1 cell)
function findAdjacentSet(
  board: TileSet[],
  positions: Map<string, SetPosition>,
  row: number,
  col: number
): { set: TileSet; pos: SetPosition; relation: 'before' | 'after' | 'inside' } | null {
  for (const set of board) {
    const pos = positions.get(set.id);
    if (!pos || pos.row !== row) continue;

    const setStart = pos.col;
    const setEnd = pos.col + set.tiles.length - 1;

    // Check if col is inside the set
    if (col >= setStart && col <= setEnd) {
      return { set, pos, relation: 'inside' };
    }
    // Check if col is directly before the set (adjacent)
    if (col === setStart - 1) {
      return { set, pos, relation: 'before' };
    }
    // Check if col is directly after the set (adjacent)
    if (col === setEnd + 1) {
      return { set, pos, relation: 'after' };
    }
  }
  return null;
}

// ── Game ──────────────────────────────────────────────────────────────────────

export default function Game() {
  const {
    gameState,
    myId,
    localHand,
    hintTileIds,
    workingBoard,
    workingPositions,
    setWorkingBoard,
    setWorkingPositions,
    setLocalHand,
    clearWorkingState,
    initWorkingState,
    sortMode,
    setSortMode,
  } = useGameStore();

  const [activeTile, setActiveTile] = useState<Tile | null>(null);

  // Track where tiles came from for double-click to return
  type TileOrigin = { type: 'hand'; index: number } | { type: 'board'; setId: string; index: number; position: SetPosition };
  const [tileOrigins, setTileOrigins] = useState<Map<string, TileOrigin>>(new Map());

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } })
  );

  if (!gameState) return null;

  const isMyTurn =
    myId &&
    gameState.phase === 'playing' &&
    gameState.players[gameState.currentPlayerIndex]?.id === myId;

  const isPaused = gameState.phase === 'paused';
  const isFinished = gameState.phase === 'finished';

  const currentPlayer = gameState.players[gameState.currentPlayerIndex];

  // What to display: working board if my turn, else committed state
  // Hand is always localHand (player can always rearrange their hand)
  const displayBoard = isMyTurn && workingBoard ? workingBoard : gameState.board;
  const displayPositions = isMyTurn && workingPositions ? workingPositions : initializePositions(gameState.board);
  const displayHand = localHand;

  // Highlight invalid sets only during player's turn (helps spot mistakes before ending turn)
  const invalidSetIds = isMyTurn && workingBoard ? getInvalidSetIds(workingBoard) : undefined;

  // ── Sound effects ───────────────────────────────────────────────────────────

  // Play sound when it becomes my turn
  const prevIsMyTurn = useRef(isMyTurn);
  useEffect(() => {
    if (isMyTurn && !prevIsMyTurn.current) {
      playTurnStartSound();
    }
    prevIsMyTurn.current = isMyTurn;
  }, [isMyTurn]);

  // Play sound on game end
  useEffect(() => {
    if (isFinished && gameState.winnerId) {
      if (gameState.winnerId === myId) {
        playWinSound();
      } else {
        playLoseSound();
      }
    }
  }, [isFinished, gameState.winnerId, myId]);

  // ── DnD handlers ───────────────────────────────────────────────────────────

  function onDragStart(event: DragStartEvent) {
    const tile = event.active.data.current?.tile as Tile | undefined;
    if (tile) setActiveTile(tile);
  }

  function onDragEnd(event: DragEndEvent) {
    setActiveTile(null);
    const { active, over } = event;
    if (!over) return;

    // Play tile placement sound on successful drop
    playTilePlaceSound();

    const tileId = String(active.id);
    const overId = String(over.id);
    const overData = over.data.current as { type?: string; setId?: string; row?: number; col?: number } | undefined;
    const overType = overData?.type;

    // ── Hand reordering (always allowed) ──
    const isHandSource = localHand.some(t => t.id === tileId);
    const isHandTarget = overId === 'hand' || overType === 'hand' || localHand.some(t => t.id === overId);

    if (isHandSource && isHandTarget) {
      if (tileId === overId) return;
      const oldIdx = localHand.findIndex(t => t.id === tileId);
      const newIdx = localHand.findIndex(t => t.id === overId);
      if (oldIdx === -1) return;
      // If dropping on the hand container itself, move to end
      const targetIdx = newIdx === -1 ? localHand.length - 1 : newIdx;
      setLocalHand(arrayMove(localHand, oldIdx, targetIdx));
      // Clear sort mode since user manually rearranged
      setSortMode(null);
      return;
    }

    // ── Board interactions require it to be my turn ──
    if (!isMyTurn || !workingBoard || !workingPositions) return;

    const board = workingBoard;
    const positions = workingPositions;
    const hand = localHand;

    const source = findContainerOfTile(tileId, board, hand);
    if (!source) return;

    // Record origin if not already tracked (for double-click to return)
    if (!tileOrigins.has(tileId)) {
      const newOrigins = new Map(tileOrigins);
      if (source.type === 'hand') {
        const idx = hand.findIndex(t => t.id === tileId);
        newOrigins.set(tileId, { type: 'hand', index: idx });
      } else {
        const set = board.find(s => s.id === source.setId);
        const pos = positions.get(source.setId);
        if (set && pos) {
          const idx = set.tiles.findIndex(t => t.id === tileId);
          newOrigins.set(tileId, { type: 'board', setId: source.setId, index: idx, position: pos });
        }
      }
      setTileOrigins(newOrigins);
    }

    // ── Drop on hand from board - NOT ALLOWED ──
    // In Rummikub, tiles on the board must stay on the board
    if (overId === 'hand' || overType === 'hand') {
      if (source.type === 'set') {
        // Can't move board tiles back to hand - ignore the drop
        return;
      }
      return;
    }

    // ── Drop on grid cell ──
    if (overType === 'grid-cell' && overData?.row !== undefined && overData?.col !== undefined) {
      const targetRow = overData.row;
      const targetCol = overData.col;

      // Check if this cell is adjacent to or inside an existing set
      const adjacentInfo = findAdjacentSet(board, positions, targetRow, targetCol);

      if (adjacentInfo) {
        const { set: targetSet, pos: targetPos, relation } = adjacentInfo;

        if (relation === 'before') {
          // Prepend to set and update position
          if (source.type === 'hand') {
            const [newHand, moved] = removeTileFromHand(hand, tileId);
            if (!moved) return;
            const newBoard = board.map(s =>
              s.id === targetSet.id ? { ...s, tiles: [moved, ...s.tiles] } : s
            );
            const newPositions = new Map(positions);
            newPositions.set(targetSet.id, { row: targetRow, col: targetCol });
            setWorkingBoard(newBoard, newPositions);
            setLocalHand(newHand);
          } else if (source.type === 'set') {
            const [newBoard, moved] = removeTileFromBoard(board, tileId);
            if (!moved) return;
            const newBoard2 = newBoard.map(s =>
              s.id === targetSet.id ? { ...s, tiles: [moved, ...s.tiles] } : s
            );
            const newPositions = new Map(positions);
            for (const setId of positions.keys()) {
              if (!newBoard2.some(s => s.id === setId)) newPositions.delete(setId);
            }
            newPositions.set(targetSet.id, { row: targetRow, col: targetCol });
            setWorkingBoard(newBoard2, newPositions);
          }
        } else if (relation === 'after') {
          // Append to set
          if (source.type === 'hand') {
            const [newHand, moved] = removeTileFromHand(hand, tileId);
            if (!moved) return;
            const newBoard = board.map(s =>
              s.id === targetSet.id ? { ...s, tiles: [...s.tiles, moved] } : s
            );
            setWorkingBoard(newBoard, positions);
            setLocalHand(newHand);
          } else if (source.type === 'set') {
            const [newBoard, moved] = removeTileFromBoard(board, tileId);
            if (!moved) return;
            const newBoard2 = newBoard.map(s =>
              s.id === targetSet.id ? { ...s, tiles: [...s.tiles, moved] } : s
            );
            const newPositions = new Map(positions);
            for (const setId of positions.keys()) {
              if (!newBoard2.some(s => s.id === setId)) newPositions.delete(setId);
            }
            setWorkingBoard(newBoard2, newPositions);
          }
        } else {
          // Inside the set - insert at position
          const insertIdx = targetCol - targetPos.col;
          if (source.type === 'hand') {
            const [newHand, moved] = removeTileFromHand(hand, tileId);
            if (!moved) return;
            const newBoard = board.map(s => {
              if (s.id !== targetSet.id) return s;
              const tiles = [...s.tiles];
              tiles.splice(insertIdx, 0, moved);
              return { ...s, tiles };
            });
            setWorkingBoard(newBoard, positions);
            setLocalHand(newHand);
          } else if (source.type === 'set') {
            const [newBoard, moved, fromSetId] = removeTileFromBoard(board, tileId);
            if (!moved) return;
            let adjustedIdx = insertIdx;
            if (fromSetId === targetSet.id) {
              const origIdx = board.find(s => s.id === targetSet.id)!.tiles.findIndex(t => t.id === tileId);
              if (origIdx < insertIdx) adjustedIdx--;
            }
            const newBoard2 = newBoard.map(s => {
              if (s.id !== targetSet.id) return s;
              const tiles = [...s.tiles];
              tiles.splice(Math.max(0, adjustedIdx), 0, moved);
              return { ...s, tiles };
            });
            const newPositions = new Map(positions);
            for (const setId of positions.keys()) {
              if (!newBoard2.some(s => s.id === setId)) newPositions.delete(setId);
            }
            setWorkingBoard(newBoard2, newPositions);
          }
        }
      } else {
        // Not adjacent to any set - create new set (allows multiple sets per row)
        const newSetId = uuid();
        const newSet: TileSet = { id: newSetId, tiles: [] };

        if (source.type === 'hand') {
          const [newHand, moved] = removeTileFromHand(hand, tileId);
          if (!moved) return;
          newSet.tiles = [moved];
          const newBoard = [...board, newSet];
          const newPositions = new Map(positions);
          newPositions.set(newSetId, { row: targetRow, col: targetCol });
          setWorkingBoard(newBoard, newPositions);
          setLocalHand(newHand);
        } else if (source.type === 'set') {
          const [newBoard, moved] = removeTileFromBoard(board, tileId);
          if (!moved) return;
          newSet.tiles = [moved];
          const newBoard2 = [...newBoard, newSet];
          const newPositions = new Map(positions);
          for (const setId of positions.keys()) {
            if (!newBoard2.some(s => s.id === setId)) newPositions.delete(setId);
          }
          newPositions.set(newSetId, { row: targetRow, col: targetCol });
          setWorkingBoard(newBoard2, newPositions);
        }
      }
      return;
    }

    // ── Drop on a tile (reorder within set or move between sets) ──
    if (overType === 'tile' && overData?.setId) {
      const targetSetId = overData.setId;
      const targetSet = board.find(s => s.id === targetSetId);
      if (!targetSet) return;

      // Same set reordering
      if (source.type === 'set' && source.setId === targetSetId) {
        const oldIdx = targetSet.tiles.findIndex(t => t.id === tileId);
        const newIdx = targetSet.tiles.findIndex(t => t.id === overId);
        if (oldIdx === -1 || newIdx === -1) return;
        const newBoard = board.map(s =>
          s.id === targetSetId ? { ...s, tiles: arrayMove(s.tiles, oldIdx, newIdx) } : s
        );
        setWorkingBoard(newBoard, positions);
        return;
      }

      // Cross-set move
      const overIdx = targetSet.tiles.findIndex(t => t.id === overId);
      if (source.type === 'hand') {
        const [newHand, moved] = removeTileFromHand(hand, tileId);
        if (!moved) return;
        const newBoard = board.map(s => {
          if (s.id !== targetSetId) return s;
          const tiles = [...s.tiles];
          tiles.splice(overIdx, 0, moved);
          return { ...s, tiles };
        });
        setWorkingBoard(newBoard, positions);
        setLocalHand(newHand);
      } else if (source.type === 'set') {
        const [newBoard, moved] = removeTileFromBoard(board, tileId);
        if (!moved) return;
        const newBoard2 = newBoard.map(s => {
          if (s.id !== targetSetId) return s;
          const tiles = [...s.tiles];
          tiles.splice(Math.max(0, overIdx), 0, moved);
          return { ...s, tiles };
        });
        const newPositions = new Map(positions);
        for (const setId of positions.keys()) {
          if (!newBoard2.some(s => s.id === setId)) newPositions.delete(setId);
        }
        setWorkingBoard(newBoard2, newPositions);
      }
    }
  }

  // ── Actions ────────────────────────────────────────────────────────────────

  function endTurn() {
    if (!workingBoard || !workingPositions) return;
    // Include positions on each TileSet before submitting
    const boardWithPositions = workingBoard.map(set => ({
      ...set,
      position: workingPositions.get(set.id),
    }));
    socket.emit('game:submit-turn', boardWithPositions);
    useGameStore.getState().clearWorkingState();
    setTileOrigins(new Map()); // Clear origins on turn end
  }

  function sortByNumber() {
    setSortMode('number');
    setLocalHand(applySortMode([...localHand], 'number'));
  }

  function sortByColor() {
    setSortMode('color');
    setLocalHand(applySortMode([...localHand], 'color'));
  }

  function resetTurn() {
    initWorkingState();
    setTileOrigins(new Map()); // Clear origins on reset
  }

  // Double-click to return tile to its original position
  function handleTileDoubleClick(tileId: string) {
    if (!isMyTurn || !workingBoard || !workingPositions) return;

    const origin = tileOrigins.get(tileId);
    if (!origin) return;

    const board = workingBoard;
    const positions = workingPositions;
    const hand = localHand;

    // Find where the tile currently is
    const currentSource = findContainerOfTile(tileId, board, hand);
    if (!currentSource) return;

    // Get the tile
    let tile: Tile | null = null;
    if (currentSource.type === 'hand') {
      tile = hand.find(t => t.id === tileId) ?? null;
    } else {
      const set = board.find(s => s.id === currentSource.setId);
      tile = set?.tiles.find(t => t.id === tileId) ?? null;
    }
    if (!tile) return;

    // Remove from current location
    let newBoard = board;
    let newHand = hand;
    let newPositions = new Map(positions);

    if (currentSource.type === 'hand') {
      newHand = hand.filter(t => t.id !== tileId);
    } else {
      const [boardAfterRemove] = removeTileFromBoard(board, tileId);
      newBoard = boardAfterRemove;
      // Clean up positions for empty sets
      for (const setId of positions.keys()) {
        if (!newBoard.some(s => s.id === setId)) newPositions.delete(setId);
      }
    }

    // Return to origin
    if (origin.type === 'hand') {
      // Insert back at original index (or end if index is out of bounds)
      const insertIdx = Math.min(origin.index, newHand.length);
      newHand = [...newHand.slice(0, insertIdx), tile, ...newHand.slice(insertIdx)];
      setLocalHand(newHand);
      setWorkingBoard(newBoard, newPositions);
    } else {
      // Return to board - find the set or create it
      const existingSet = newBoard.find(s => s.id === origin.setId);
      if (existingSet) {
        // Insert at original index
        const insertIdx = Math.min(origin.index, existingSet.tiles.length);
        const newTiles = [...existingSet.tiles.slice(0, insertIdx), tile, ...existingSet.tiles.slice(insertIdx)];
        newBoard = newBoard.map(s => s.id === origin.setId ? { ...s, tiles: newTiles } : s);
      } else {
        // Set was deleted, recreate it
        newBoard = [...newBoard, { id: origin.setId, tiles: [tile] }];
        newPositions.set(origin.setId, origin.position);
      }
      setWorkingBoard(newBoard, newPositions);
      if (currentSource.type === 'hand') {
        setLocalHand(newHand);
      }
    }

    // Remove from origins since it's back where it started
    const newOrigins = new Map(tileOrigins);
    newOrigins.delete(tileId);
    setTileOrigins(newOrigins);

    playTilePlaceSound();
  }

  function togglePause() {
    if (isPaused) socket.emit('game:resume');
    else socket.emit('game:pause');
  }

  // ── Keyboard shortcuts ────────────────────────────────────────────────────

  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    // Don't trigger shortcuts when typing in input fields
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;

    if (e.key === 'Enter' && isMyTurn && !isPaused && !isFinished) {
      e.preventDefault();
      endTurn();
    } else if (e.key === 'Escape' && isMyTurn && !isPaused && !isFinished) {
      e.preventDefault();
      resetTurn();
    }
  }, [isMyTurn, isPaused, isFinished, workingBoard, workingPositions]);

  useEffect(() => {
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
    >
      <div className="h-screen flex flex-col overflow-hidden">
        {/* Top bar */}
        <div className="flex items-center justify-between px-4 py-2 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-4">
            <span className="text-white/30 text-sm tracking-widest">RUMMY CUBE</span>
            {isMyTurn && gameState.turnEndsAt > 0 && <Timer endsAt={gameState.turnEndsAt} />}
          </div>

          <div className="flex items-center gap-2">
            <div className="flex gap-3 mr-4">
              {gameState.players.map((p, i) => {
                const isBot = p.id.startsWith('bot-');
                const isCurrent = i === gameState.currentPlayerIndex && gameState.phase === 'playing';
                return (
                  <div
                    key={p.id}
                    className={[
                      'flex flex-col items-center text-xs transition-all duration-300',
                      isCurrent ? (isBot ? 'text-cyan-400 scale-110' : 'text-white scale-110') : 'text-white/30',
                    ].join(' ')}
                  >
                    <span className="truncate max-w-[80px]">
                      {isBot && '🤖 '}{p.name}
                    </span>
                    <span className="text-[10px] opacity-60">{p.handCount} tiles</span>
                  </div>
                );
              })}
            </div>

            <button
              onClick={togglePause}
              className="px-4 py-2 text-sm text-white/50 hover:text-white/80 bg-white/5 hover:bg-white/10 border border-white/20 rounded-lg transition-colors"
            >
              {isPaused ? 'Resume' : 'Pause'}
            </button>
          </div>
        </div>

        {/* Paused overlay */}
        {isPaused && (
          <div className="absolute inset-0 z-10 bg-[#0f1117]/95 flex items-center justify-center">
            <div className="text-center">
              <div className="text-4xl font-light text-white/60 mb-4">Game Paused</div>
              <button
                onClick={togglePause}
                className="px-8 py-3 text-lg bg-white/10 hover:bg-white/20 border border-white/30 rounded-lg text-white/70 hover:text-white transition-colors"
              >
                Resume
              </button>
            </div>
          </div>
        )}

        {/* Finished overlay with scores */}
        {isFinished && (
          <div className="absolute inset-0 z-10 bg-[#0f1117]/95 flex items-center justify-center animate-fade-in">
            <div className="text-center max-w-md w-full px-4 animate-bounce-in">
              <div className="text-4xl font-light text-white/80 mb-6">
                {gameState.winnerId === myId ? '🎉 You Win!' : `${gameState.players.find(p => p.id === gameState.winnerId)?.name} Wins!`}
              </div>

              {/* Final scores */}
              <div className="bg-white/5 rounded-xl p-4 mb-6">
                <div className="text-white/40 text-xs tracking-widest mb-3">FINAL SCORES</div>
                <div className="space-y-2">
                  {[...gameState.players]
                    .filter(p => !p.isSpectator)
                    .sort((a, b) => (a.finalScore ?? 999) - (b.finalScore ?? 999))
                    .map((p, i) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between px-3 py-2 rounded-lg ${
                          p.id === gameState.winnerId
                            ? 'bg-green-500/20 text-green-400'
                            : p.id === myId
                            ? 'bg-white/10 text-white'
                            : 'text-white/60'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className="text-white/30 text-sm w-5">{i + 1}.</span>
                          {p.id.startsWith('bot-') && '🤖 '}
                          {p.name}
                          {p.id === myId && ' (you)'}
                        </span>
                        <span className="font-mono">
                          {p.finalScore === 0 ? '🏆' : `${p.finalScore} pts`}
                        </span>
                      </div>
                    ))}
                </div>
              </div>

              {/* Play Again button (host only) */}
              {gameState.players.find(p => p.id === myId) && (
                <button
                  onClick={() => socket.emit('game:restart')}
                  className="px-8 py-3 text-lg bg-white/10 hover:bg-white/20 border border-white/30 rounded-lg text-white/70 hover:text-white transition-colors"
                >
                  Play Again
                </button>
              )}
            </div>
          </div>
        )}

        {/* Last turn info */}
        {gameState.lastTurn && gameState.phase === 'playing' && !isPaused && (
          <div key={gameState.lastTurn.playerId + gameState.currentPlayerIndex} className="text-center py-1 text-xs text-white/40 bg-white/5 border-b border-white/5 animate-slide-up">
            {gameState.lastTurn.drewTile ? (
              <span>
                {gameState.lastTurn.playerId.startsWith('bot-') && '🤖 '}
                <span className="text-white/60">{gameState.lastTurn.playerName}</span> drew a tile
              </span>
            ) : (
              <span>
                {gameState.lastTurn.playerId.startsWith('bot-') && '🤖 '}
                <span className="text-white/60">{gameState.lastTurn.playerName}</span>{' '}
                played {gameState.lastTurn.tilesPlayed} tile{gameState.lastTurn.tilesPlayed !== 1 ? 's' : ''}
              </span>
            )}
          </div>
        )}

        {/* Board */}
        <Board
          sets={displayBoard}
          positions={displayPositions}
          hintTileIds={hintTileIds}
          invalidSetIds={invalidSetIds}
          readonly={!isMyTurn || isPaused}
          onTileDoubleClick={isMyTurn ? handleTileDoubleClick : undefined}
        />

        {/* Actions bar - always show sort buttons, turn actions only when it's my turn */}
        {!isPaused && gameState.phase === 'playing' && (
          <div className="flex items-center gap-3 px-4 py-3 border-t border-white/10 flex-shrink-0">
            <span className="text-white/30 text-sm">
              Bag: {gameState.bagCount}
            </span>
            <div className="flex gap-2 ml-2">
              <button
                onClick={sortByNumber}
                className={`px-3 py-2 text-sm border rounded-lg transition-colors ${sortMode === 'number' ? 'text-white bg-white/10 border-white/40' : 'text-white/40 hover:text-white/70 bg-white/5 border-white/20'}`}
                title="Sort by number"
              >
                123
              </button>
              <button
                onClick={sortByColor}
                className={`px-3 py-2 text-sm border rounded-lg transition-colors ${sortMode === 'color' ? 'text-white bg-white/10 border-white/40' : 'text-white/40 hover:text-white/70 bg-white/5 border-white/20'}`}
                title="Sort by color"
              >
                ▣
              </button>
            </div>
            <div className="flex-1" />
            {isMyTurn ? (
              <>
                <button
                  onClick={resetTurn}
                  className="px-4 py-2 text-sm text-white/50 hover:text-white/80 bg-white/5 hover:bg-white/10 border border-white/20 rounded-lg transition-colors"
                  title="Reset turn (Esc)"
                >
                  Reset <span className="text-white/30 text-xs ml-1">Esc</span>
                </button>
                <button
                  onClick={endTurn}
                  className="px-5 py-2 text-sm bg-white/15 hover:bg-white/25 text-white border border-white/30 rounded-lg transition-colors font-medium"
                  title="End turn (Enter)"
                >
                  End Turn <span className="text-white/50 text-xs ml-1">↵</span>
                </button>
              </>
            ) : (
              <span className={`text-sm ${currentPlayer?.id.startsWith('bot-') ? 'text-cyan-400/50' : 'text-white/30'}`}>
                {currentPlayer?.id.startsWith('bot-') && '🤖 '}
                {currentPlayer?.name}&apos;s turn
                {currentPlayer && gameState.turnEndsAt > 0 && <Timer endsAt={gameState.turnEndsAt} />}
              </span>
            )}
          </div>
        )}

        {/* Hand - always interactive so player can rearrange while waiting */}
        <Hand
          tiles={displayHand}
          hintTileIds={hintTileIds}
          sortMode={sortMode}
          readonly={isPaused}
          onTileDoubleClick={isMyTurn ? handleTileDoubleClick : undefined}
        />
      </div>

      <DragOverlay>
        {activeTile ? <TileComponent tile={activeTile} /> : null}
      </DragOverlay>

      <Chat />
    </DndContext>
  );
}
