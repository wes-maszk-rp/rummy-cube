import { v4 as uuid } from 'uuid';
import {
  Tile,
  TileSet,
  PublicGameState,
  PublicPlayer,
  GameSettings,
  DEFAULT_SETTINGS,
  TurnHistoryEntry,
} from '@rummy-cube/shared';
import { createTileBag, drawTiles, shuffle } from './tiles';
import {
  isBoardValid,
  isValidSet,
  setPoints,
  computeBoardJokerRepresentations,
  findInitialMeldHint,
} from './validator';

interface PlayerState {
  id: string;
  name: string;
  hand: Tile[];
  hasInitialMeld: boolean;
  isConnected: boolean;
  isSpectator: boolean;
}

interface TurnSnapshot {
  board: TileSet[];
  hand: Tile[];
}

type GamePhase = 'waiting' | 'playing' | 'paused' | 'finished';

export class GameEngine {
  readonly id: string;
  private players: PlayerState[] = [];
  private board: TileSet[] = [];
  private bag: Tile[] = [];
  private phase: GamePhase = 'waiting';
  private currentPlayerIndex = 0;
  private turnEndsAt = 0;
  private turnTimer: NodeJS.Timeout | null = null;
  private pauseTimeRemainingMs = 0;
  private turnSnapshot: TurnSnapshot | null = null;
  private winnerId?: string;
  private lastTurn?: TurnHistoryEntry;
  settings: GameSettings = { ...DEFAULT_SETTINGS };

  // Called when the turn expires — override to wire socket emit
  onTurnTimeout?: (playerId: string) => void;
  onStateChange?: () => void;

  constructor(id: string) {
    this.id = id;
  }

  // ── Player management ────────────────────────────────────────────────────

  addPlayer(id: string, name: string, isSpectator = false): void {
    this.players.push({
      id,
      name,
      hand: [],
      hasInitialMeld: false,
      isConnected: true,
      isSpectator,
    });
  }

  removePlayer(id: string): void {
    const p = this.players.find(p => p.id === id);
    if (p) p.isConnected = false;
  }

  reconnectPlayer(id: string): void {
    const p = this.players.find(p => p.id === id);
    if (p) p.isConnected = true;
  }

  getPlayer(id: string): PlayerState | undefined {
    return this.players.find(p => p.id === id);
  }

  getPlayerHand(id: string): Tile[] {
    return this.players.find(p => p.id === id)?.hand ?? [];
  }

  getInitialMeldHint(id: string): string[] | null {
    const p = this.players.find(p => p.id === id);
    if (!p || p.hasInitialMeld) return null;
    return findInitialMeldHint(p.hand);
  }

  // ── Game lifecycle ───────────────────────────────────────────────────────

  startGame(): void {
    const activePlayers = this.players.filter(p => !p.isSpectator);
    if (activePlayers.length < 1) throw new Error('Need at least 1 player');

    // Shuffle player order
    const shuffled = shuffle(activePlayers);
    this.players = [
      ...shuffled,
      ...this.players.filter(p => p.isSpectator),
    ];

    this.bag = createTileBag();
    this.board = [];

    // Deal 14 tiles to each non-spectator
    for (const p of this.players.filter(p => !p.isSpectator)) {
      const { drawn, remaining } = drawTiles(this.bag, 14);
      p.hand = drawn;
      this.bag = remaining;
    }

    this.phase = 'playing';
    this.currentPlayerIndex = 0;
    this.startTurn();
  }

  private startTurn(): void {
    this.clearTimer();
    const player = this.activePlayers[this.currentPlayerIndex];
    if (!player) return;

    // Snapshot board + hand so we can revert on invalid move
    this.turnSnapshot = {
      board: deepCopyBoard(this.board),
      hand: [...player.hand],
    };

    const solo = this.activePlayers.length === 1;
    if (solo) {
      // No timer in solo mode
      this.turnEndsAt = 0;
      return;
    }

    const durationMs = this.settings.turnTimeSeconds * 1000;
    this.turnEndsAt = Date.now() + durationMs;

    this.turnTimer = setTimeout(() => {
      this.handleTurnTimeout(player.id);
    }, durationMs);

    this.onStateChange?.();
  }

  private handleTurnTimeout(playerId: string): void {
    this.revertTurn();
    this.autoDraw(this.activePlayers[this.currentPlayerIndex]);
    this.advanceTurn();
    this.onTurnTimeout?.(playerId);
    this.onStateChange?.();
  }

  private revertTurn(): void {
    if (!this.turnSnapshot) return;
    this.board = this.turnSnapshot.board;
    const player = this.activePlayers[this.currentPlayerIndex];
    if (player) player.hand = this.turnSnapshot.hand;
    this.turnSnapshot = null;
  }

  // ── Player actions ───────────────────────────────────────────────────────

  /**
   * Player submits proposed board at end of turn.
   * Returns { ok, error? }
   */
  submitTurn(playerId: string, proposedBoard: TileSet[]): { ok: boolean; error?: string } {
    if (this.phase !== 'playing') return { ok: false, error: 'Not in play phase' };

    const player = this.activePlayers[this.currentPlayerIndex];
    if (!player || player.id !== playerId) return { ok: false, error: 'Not your turn' };

    const snapshot = this.turnSnapshot!;
    const poolIds = new Set([
      ...snapshot.board.flatMap(s => s.tiles.map(t => t.id)),
      ...snapshot.hand.map(t => t.id),
    ]);

    // Verify no phantom tiles
    for (const set of proposedBoard) {
      for (const tile of set.tiles) {
        if (!poolIds.has(tile.id)) return { ok: false, error: 'Unknown tile in proposed board' };
      }
    }

    const proposedIds = new Set(proposedBoard.flatMap(s => s.tiles.map(t => t.id)));

    // Compute new hand: pool - proposed board
    const newHand = [...snapshot.hand, ...snapshot.board.flatMap(s => s.tiles)]
      .filter(t => !proposedIds.has(t.id));

    // No tiles played — auto-draw and pass (checked before anything else)
    if (newHand.length === snapshot.hand.length) {
      this.revertTurn();
      this.autoDraw(player);
      this.lastTurn = {
        playerId: player.id,
        playerName: player.name,
        tilesPlayed: 0,
        drewTile: true,
      };
      this.clearTimer();
      this.advanceTurn();
      this.onStateChange?.();
      return { ok: true };
    }

    // Validate board
    if (!isBoardValid(proposedBoard)) {
      return this.invalidMoveResponse(player);
    }

    // For initial meld: tiles added to board (from hand) must form valid sets totaling 30+
    // AND the player cannot have rearranged existing board tiles.
    if (!player.hasInitialMeld) {
      const prevBoardIds = new Set(snapshot.board.flatMap(s => s.tiles.map(t => t.id)));
      const addedToBoard = proposedBoard
        .flatMap(s => s.tiles)
        .filter(t => !prevBoardIds.has(t.id));

      // Check existing board tiles weren't moved
      for (const set of snapshot.board) {
        for (const tile of set.tiles) {
          if (!proposedIds.has(tile.id)) {
            return this.invalidMoveResponse(player, 'Cannot rearrange board on initial meld');
          }
        }
      }

      // The NEW tiles must form valid sets totaling 30+
      const newTileIds = new Set(addedToBoard.map(t => t.id));
      const newSetsOnly = proposedBoard
        .map(s => ({ ...s, tiles: s.tiles.filter(t => newTileIds.has(t.id)) }))
        .filter(s => s.tiles.length > 0);

      const allNewValid = newSetsOnly.every(s => isValidSet(s.tiles));
      const totalPoints = newSetsOnly.reduce((sum, s) => sum + setPoints(s.tiles), 0);

      if (!allNewValid || totalPoints < 30) {
        return this.invalidMoveResponse(player, 'Initial meld must be valid sets totaling 30+ points');
      }

      player.hasInitialMeld = true;
    }

    // Annotate joker representations
    this.board = computeBoardJokerRepresentations(proposedBoard);
    const tilesPlayed = snapshot.hand.length - newHand.length;
    player.hand = newHand;
    this.turnSnapshot = null;

    this.lastTurn = {
      playerId: player.id,
      playerName: player.name,
      tilesPlayed,
      drewTile: false,
    };

    this.clearTimer();

    // Check win condition
    if (player.hand.length === 0) {
      this.phase = 'finished';
      this.winnerId = player.id;
      this.turnEndsAt = 0;
      this.onStateChange?.();
      return { ok: true };
    }

    this.advanceTurn();
    this.onStateChange?.();
    return { ok: true };
  }

  private invalidMoveResponse(player: PlayerState, msg?: string): { ok: boolean; error?: string } {
    const error = msg ?? 'Invalid board state — reverting';
    this.revertTurn();

    if (this.settings.penaltyOnInvalidMove && this.bag.length >= this.settings.penaltyTileCount) {
      const { drawn, remaining } = drawTiles(this.bag, this.settings.penaltyTileCount);
      this.bag = remaining;
      player.hand = [...player.hand, ...drawn];
    } else {
      this.autoDraw(player);
    }

    this.clearTimer();
    this.advanceTurn();
    this.onStateChange?.();
    return { ok: false, error };
  }

  private autoDraw(player: PlayerState | undefined): void {
    if (!player || this.bag.length === 0) return;
    const { drawn, remaining } = drawTiles(this.bag, 1);
    this.bag = remaining;
    player.hand = [...player.hand, ...drawn];
  }

  drawTile(playerId: string): { ok: boolean; tile?: Tile; error?: string } {
    if (this.phase !== 'playing') return { ok: false, error: 'Not in play phase' };

    const player = this.activePlayers[this.currentPlayerIndex];
    if (!player || player.id !== playerId) return { ok: false, error: 'Not your turn' };

    if (this.bag.length === 0) {
      // No tiles left — just pass
      this.clearTimer();
      this.turnSnapshot = null;
      this.advanceTurn();
      this.onStateChange?.();
      return { ok: true };
    }

    const { drawn, remaining } = drawTiles(this.bag, 1);
    this.bag = remaining;
    player.hand = [...player.hand, ...drawn];
    this.turnSnapshot = null;

    this.clearTimer();
    this.advanceTurn();
    this.onStateChange?.();
    return { ok: true, tile: drawn[0] };
  }

  pauseGame(requesterId: string): boolean {
    if (this.phase !== 'playing') return false;

    this.clearTimer();
    this.pauseTimeRemainingMs = Math.max(0, this.turnEndsAt - Date.now());
    this.phase = 'paused';
    this.onStateChange?.();
    return true;
  }

  resumeGame(requesterId: string): boolean {
    if (this.phase !== 'paused') return false;

    this.phase = 'playing';
    const player = this.activePlayers[this.currentPlayerIndex];

    if (player && this.pauseTimeRemainingMs > 0) {
      this.turnEndsAt = Date.now() + this.pauseTimeRemainingMs;
      this.turnTimer = setTimeout(() => {
        this.handleTurnTimeout(player.id);
      }, this.pauseTimeRemainingMs);
    }

    this.onStateChange?.();
    return true;
  }

  // ── Helpers ──────────────────────────────────────────────────────────────

  private get activePlayers(): PlayerState[] {
    return this.players.filter(p => !p.isSpectator);
  }

  private advanceTurn(): void {
    const active = this.activePlayers;
    let next = (this.currentPlayerIndex + 1) % active.length;

    // Skip disconnected players (up to a full cycle)
    let attempts = 0;
    while (!active[next].isConnected && attempts < active.length) {
      next = (next + 1) % active.length;
      attempts++;
    }

    this.currentPlayerIndex = next;
    if (this.phase === 'playing') this.startTurn();
  }

  private clearTimer(): void {
    if (this.turnTimer) {
      clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
  }

  // ── Public state ─────────────────────────────────────────────────────────

  toPublicState(): PublicGameState {
    const isFinished = this.phase === 'finished';
    return {
      phase: this.phase,
      players: this.players.map(p => ({
        id: p.id,
        name: p.name,
        handCount: p.hand.length,
        hasInitialMeld: p.hasInitialMeld,
        isConnected: p.isConnected,
        isSpectator: p.isSpectator,
        // Calculate final score (points left in hand) when game ends
        finalScore: isFinished ? calculateHandPoints(p.hand) : undefined,
      } satisfies PublicPlayer)),
      board: this.phase === 'paused' ? [] : this.board,
      currentPlayerIndex: this.currentPlayerIndex,
      turnEndsAt: this.turnEndsAt,
      bagCount: this.bag.length,
      settings: this.settings,
      winnerId: this.winnerId,
      lastTurn: this.lastTurn,
    };
  }
}

// ── Utilities ────────────────────────────────────────────────────────────────

function deepCopyBoard(board: TileSet[]): TileSet[] {
  return board.map(s => ({ ...s, tiles: s.tiles.map(t => ({ ...t })) }));
}

function calculateHandPoints(hand: Tile[]): number {
  return hand.reduce((sum, tile) => {
    // Jokers are worth 30 points
    if (tile.isJoker) return sum + 30;
    return sum + tile.number;
  }, 0);
}
