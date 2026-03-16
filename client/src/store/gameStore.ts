import { create } from 'zustand';
import {
  PublicGameState,
  LobbyState,
  Tile,
  TileSet,
  ChatMessage,
  SetPosition,
} from '@rummy-cube/shared';

export type SortMode = 'number' | 'color' | null;
export type { SetPosition } from '@rummy-cube/shared';

const COLOR_ORDER: Record<string, number> = { red: 0, blue: 1, black: 2, orange: 3 };
const GRID_PADDING = 2;

export function applySortMode(hand: Tile[], mode: SortMode): Tile[] {
  if (!mode) return hand;
  const sorted = [...hand];
  if (mode === 'number') {
    sorted.sort((a, b) => a.number - b.number || (COLOR_ORDER[a.color] ?? 0) - (COLOR_ORDER[b.color] ?? 0));
  } else {
    sorted.sort((a, b) => (COLOR_ORDER[a.color] ?? 0) - (COLOR_ORDER[b.color] ?? 0) || a.number - b.number);
  }
  return sorted;
}

export function initializePositions(sets: TileSet[]): Map<string, SetPosition> {
  const positions = new Map<string, SetPosition>();
  let nextRow = GRID_PADDING;

  sets.forEach((set) => {
    // Use stored position if available, otherwise auto-assign
    if (set.position) {
      positions.set(set.id, set.position);
    } else {
      positions.set(set.id, { row: nextRow, col: GRID_PADDING });
      nextRow += 2;
    }
  });
  return positions;
}

interface GameStore {
  // Identity
  myId: string | null;
  myName: string | null;

  // Lobby
  lobbyState: LobbyState | null;

  // Game
  gameState: PublicGameState | null;
  myHand: Tile[]; // Raw hand from server
  localHand: Tile[]; // Player's arranged hand (persists across turns)
  hintTileIds: string[] | null;

  // Working state — only active during my turn (for board manipulation)
  workingBoard: TileSet[] | null;
  workingPositions: Map<string, SetPosition> | null;
  sortMode: SortMode;

  // Chat
  messages: ChatMessage[];

  // Error / notification
  notification: string | null;

  // Actions
  setMyId: (id: string) => void;
  setMyName: (name: string) => void;
  setLobbyState: (state: LobbyState) => void;
  setGameState: (state: PublicGameState) => void;
  setMyHand: (hand: Tile[]) => void;
  setLocalHand: (hand: Tile[]) => void;
  setHintTileIds: (ids: string[] | null) => void;
  initWorkingState: () => void;
  setWorkingBoard: (board: TileSet[], positions?: Map<string, SetPosition>) => void;
  setWorkingPositions: (positions: Map<string, SetPosition>) => void;
  clearWorkingState: () => void;
  setSortMode: (mode: SortMode) => void;
  addMessage: (msg: ChatMessage) => void;
  setNotification: (msg: string | null) => void;
}

export const useGameStore = create<GameStore>((set, get) => ({
  myId: null,
  myName: null,
  lobbyState: null,
  gameState: null,
  myHand: [],
  localHand: [],
  hintTileIds: null,
  workingBoard: null,
  workingPositions: null,
  sortMode: null,
  messages: [],
  notification: null,

  setMyId: id => set({ myId: id }),
  setMyName: name => set({ myName: name }),
  setLobbyState: state => set({ lobbyState: state }),

  setGameState: state => {
    const prev = get();
    const myId = prev.myId;
    const isMyTurn =
      myId &&
      state.phase === 'playing' &&
      state.players[state.currentPlayerIndex]?.id === myId;

    set({ gameState: state });

    // Init working board at start of my turn
    if (isMyTurn && !prev.workingBoard) {
      const board = state.board.map(s => ({ ...s, tiles: [...s.tiles] }));
      set({
        workingBoard: board,
        workingPositions: initializePositions(board),
      });
    }

    // Clear working board state if turn moved away from me (but keep localHand!)
    if (!isMyTurn) {
      set({ workingBoard: null, workingPositions: null });
    }
  },

  setMyHand: hand => {
    const { localHand, sortMode } = get();
    const currentIds = new Set(localHand.map(t => t.id));
    const newIds = new Set(hand.map(t => t.id));

    // Find added tiles (in new hand but not in local)
    const added = hand.filter(t => !currentIds.has(t.id));
    // Find removed tiles (in local but not in new hand)
    const removedIds = new Set(localHand.filter(t => !newIds.has(t.id)).map(t => t.id));

    // Keep existing tiles that are still valid, preserving order
    let updatedHand = localHand.filter(t => !removedIds.has(t.id));

    // Insert new tiles according to sort mode
    if (added.length > 0) {
      if (sortMode) {
        // Insert each new tile in sorted position
        for (const tile of added) {
          const insertIdx = findSortedInsertIndex(updatedHand, tile, sortMode);
          updatedHand.splice(insertIdx, 0, tile);
        }
      } else {
        // No sort mode - just append to end
        updatedHand = [...updatedHand, ...added];
      }
    }

    set({ myHand: hand, localHand: updatedHand });
  },

  setLocalHand: hand => set({ localHand: hand }),

  setHintTileIds: ids => set({ hintTileIds: ids }),

  initWorkingState: () => {
    const { gameState, localHand } = get();
    if (!gameState) return;
    const board = gameState.board.map(s => ({ ...s, tiles: [...s.tiles] }));
    set({
      workingBoard: board,
      workingPositions: initializePositions(board),
    });
  },

  setWorkingBoard: (board, positions) => {
    if (positions) {
      set({ workingBoard: board, workingPositions: positions });
    } else {
      set({ workingBoard: board });
    }
  },

  setWorkingPositions: positions => set({ workingPositions: positions }),
  clearWorkingState: () => set({ workingBoard: null, workingPositions: null }),

  setSortMode: mode => set({ sortMode: mode }),

  addMessage: msg =>
    set(state => ({ messages: [...state.messages.slice(-199), msg] })),

  setNotification: msg => set({ notification: msg }),
}));

function findSortedInsertIndex(hand: Tile[], tile: Tile, mode: SortMode): number {
  if (!mode) return hand.length;

  for (let i = 0; i < hand.length; i++) {
    const cmp = compareTiles(tile, hand[i], mode);
    if (cmp <= 0) return i;
  }
  return hand.length;
}

function compareTiles(a: Tile, b: Tile, mode: SortMode): number {
  if (mode === 'number') {
    if (a.number !== b.number) return a.number - b.number;
    return (COLOR_ORDER[a.color] ?? 0) - (COLOR_ORDER[b.color] ?? 0);
  } else {
    const colorDiff = (COLOR_ORDER[a.color] ?? 0) - (COLOR_ORDER[b.color] ?? 0);
    if (colorDiff !== 0) return colorDiff;
    return a.number - b.number;
  }
}
