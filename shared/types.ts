export type TileColor = 'red' | 'blue' | 'black' | 'orange';

export interface Tile {
  id: string;
  color: TileColor;
  number: number; // 1-13; jokers use 0
  isJoker: boolean;
  // Computed when joker is on the board — what tile it's acting as
  jokerRepresents?: { color: TileColor; number: number };
}

export interface SetPosition {
  row: number;
  col: number;
}

export interface TileSet {
  id: string;
  tiles: Tile[];
  position?: SetPosition; // Grid position for display
}

export interface PublicPlayer {
  id: string;
  name: string;
  handCount: number;
  hasInitialMeld: boolean;
  isConnected: boolean;
  isSpectator: boolean;
  finalScore?: number; // Points left in hand at game end (lower is better)
}

export type GamePhase = 'waiting' | 'playing' | 'paused' | 'finished';

export interface GameSettings {
  penaltyOnInvalidMove: boolean;
  penaltyTileCount: number;
  turnTimeSeconds: number;
}

export const DEFAULT_SETTINGS: GameSettings = {
  penaltyOnInvalidMove: false,
  penaltyTileCount: 3,
  turnTimeSeconds: 45,
};

export interface TurnHistoryEntry {
  playerId: string;
  playerName: string;
  tilesPlayed: number; // How many tiles were added to the board
  drewTile: boolean; // Did the player draw a tile?
}

export interface PublicGameState {
  phase: GamePhase;
  players: PublicPlayer[];
  board: TileSet[];
  currentPlayerIndex: number;
  turnEndsAt: number; // unix ms; 0 when not playing
  bagCount: number;
  settings: GameSettings;
  winnerId?: string;
  lastTurn?: TurnHistoryEntry; // What happened on the last turn
}

export interface LobbyPlayer {
  id: string;
  name: string;
  isReady: boolean;
  isSpectator: boolean;
}

export interface LobbyState {
  id: string;
  hostId: string;
  players: LobbyPlayer[];
  settings: GameSettings;
}

export interface ChatMessage {
  id: string;
  playerId: string;
  playerName: string;
  text: string;
  timestamp: number;
}

// ── Socket event contracts ──────────────────────────────────────────────────

export interface ServerToClientEvents {
  'lobby:state': (state: LobbyState) => void;
  'lobby:error': (message: string) => void;
  'game:state': (state: PublicGameState) => void;
  'game:your-hand': (hand: Tile[]) => void;
  'game:over': (winnerId: string, winnerName: string) => void;
  'chat:message': (msg: ChatMessage) => void;
  error: (message: string) => void;
}

export interface ClientToServerEvents {
  'lobby:create': (
    lobbyName: string,
    playerName: string,
    cb: (ok: boolean, err?: string) => void
  ) => void;
  'lobby:join': (
    lobbyName: string,
    playerName: string,
    asSpectator: boolean,
    cb: (ok: boolean, err?: string) => void
  ) => void;
  'lobby:update-settings': (settings: Partial<GameSettings>) => void;
  'lobby:add-bot': () => void;
  'lobby:remove-bot': (botId: string) => void;
  'lobby:start-game': () => void;
  'game:submit-turn': (proposedBoard: TileSet[]) => void;
  'game:draw-tile': () => void;
  'game:pause': () => void;
  'game:resume': () => void;
  'game:restart': () => void;
  'chat:send': (text: string) => void;
}
