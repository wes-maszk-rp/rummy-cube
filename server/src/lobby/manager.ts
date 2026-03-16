import { v4 as uuid } from 'uuid';
import { LobbyState, LobbyPlayer, GameSettings, DEFAULT_SETTINGS } from '@rummy-cube/shared';
import { GameEngine } from '../game/engine';
import { createBotId, createBotName } from '../game/bot';

interface Lobby {
  state: LobbyState;
  engine: GameEngine | null;
  botIds: Set<string>;
}

export class LobbyManager {
  private lobbies = new Map<string, Lobby>();

  create(lobbyName: string, hostId: string, hostName: string): { ok: boolean; error?: string } {
    const id = lobbyName.toLowerCase().trim();

    if (!id || !/^[a-z0-9-]+$/.test(id)) {
      return { ok: false, error: 'Lobby name may only contain letters, numbers, and hyphens' };
    }

    if (this.lobbies.has(id)) {
      return { ok: false, error: 'A lobby with that name already exists' };
    }

    const lobby: Lobby = {
      state: {
        id,
        hostId,
        players: [{ id: hostId, name: hostName, isReady: false, isSpectator: false }],
        settings: { ...DEFAULT_SETTINGS },
      },
      engine: null,
      botIds: new Set(),
    };

    this.lobbies.set(id, lobby);
    return { ok: true };
  }

  join(
    lobbyId: string,
    playerId: string,
    playerName: string,
    asSpectator: boolean
  ): { ok: boolean; error?: string } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Lobby not found' };

    if (lobby.engine) {
      // Game already started — allow spectators to join
      if (!asSpectator) return { ok: false, error: 'Game already in progress' };
    }

    const activePlayers = lobby.state.players.filter(p => !p.isSpectator);
    if (!asSpectator && activePlayers.length >= 6) {
      return { ok: false, error: 'Lobby is full (max 6 players)' };
    }

    // Check if player is reconnecting
    const existing = lobby.state.players.find(p => p.id === playerId);
    if (!existing) {
      lobby.state.players.push({ id: playerId, name: playerName, isReady: false, isSpectator: asSpectator });
    }

    if (lobby.engine) {
      lobby.engine.reconnectPlayer(playerId);
    }

    return { ok: true };
  }

  leave(lobbyId: string, playerId: string): void {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return;

    if (lobby.engine) {
      lobby.engine.removePlayer(playerId);
    } else {
      lobby.state.players = lobby.state.players.filter(p => p.id !== playerId);

      // Reassign host if needed
      if (lobby.state.hostId === playerId && lobby.state.players.length > 0) {
        lobby.state.hostId = lobby.state.players[0].id;
      }

      if (lobby.state.players.length === 0) {
        this.lobbies.delete(lobbyId);
      }
    }
  }

  updateSettings(lobbyId: string, requesterId: string, settings: Partial<GameSettings>): boolean {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.state.hostId !== requesterId) return false;

    lobby.state.settings = { ...lobby.state.settings, ...settings };
    return true;
  }

  addBot(lobbyId: string, requesterId: string): { ok: boolean; botId?: string; error?: string } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Lobby not found' };
    if (lobby.state.hostId !== requesterId) return { ok: false, error: 'Only the host can add bots' };
    if (lobby.engine) return { ok: false, error: 'Cannot add bot after game started' };

    const activePlayers = lobby.state.players.filter(p => !p.isSpectator);
    if (activePlayers.length >= 6) return { ok: false, error: 'Lobby is full (max 6 players)' };

    const existingNames = lobby.state.players.map(p => p.name);
    const botId = createBotId();
    const botName = createBotName(existingNames);

    lobby.state.players.push({
      id: botId,
      name: botName,
      isReady: true,
      isSpectator: false,
    });
    lobby.botIds.add(botId);

    return { ok: true, botId };
  }

  removeBot(lobbyId: string, requesterId: string, botId: string): boolean {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby || lobby.state.hostId !== requesterId) return false;
    if (!lobby.botIds.has(botId)) return false;

    lobby.state.players = lobby.state.players.filter(p => p.id !== botId);
    lobby.botIds.delete(botId);
    return true;
  }

  isBot(lobbyId: string, playerId: string): boolean {
    const lobby = this.lobbies.get(lobbyId);
    return lobby?.botIds.has(playerId) ?? false;
  }

  getBotIds(lobbyId: string): string[] {
    const lobby = this.lobbies.get(lobbyId);
    return lobby ? [...lobby.botIds] : [];
  }

  startGame(lobbyId: string, requesterId: string): { ok: boolean; error?: string; engine?: GameEngine } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Lobby not found' };
    if (lobby.state.hostId !== requesterId) return { ok: false, error: 'Only the host can start the game' };

    const activePlayers = lobby.state.players.filter(p => !p.isSpectator);
    if (activePlayers.length < 1) return { ok: false, error: 'Need at least 1 player to start' };

    const engine = new GameEngine(lobbyId);
    engine.settings = { ...lobby.state.settings };

    for (const p of lobby.state.players) {
      engine.addPlayer(p.id, p.name, p.isSpectator);
    }

    engine.startGame();
    lobby.engine = engine;

    return { ok: true, engine };
  }

  restartGame(lobbyId: string, requesterId: string): { ok: boolean; error?: string; engine?: GameEngine } {
    const lobby = this.lobbies.get(lobbyId);
    if (!lobby) return { ok: false, error: 'Lobby not found' };
    if (lobby.state.hostId !== requesterId) return { ok: false, error: 'Only the host can restart the game' };
    if (!lobby.engine || lobby.engine.toPublicState().phase !== 'finished') {
      return { ok: false, error: 'Game is not finished' };
    }

    // Create fresh engine with same players
    const engine = new GameEngine(lobbyId);
    engine.settings = { ...lobby.state.settings };

    for (const p of lobby.state.players) {
      engine.addPlayer(p.id, p.name, p.isSpectator);
    }

    engine.startGame();
    lobby.engine = engine;

    return { ok: true, engine };
  }

  getLobby(id: string): Lobby | undefined {
    return this.lobbies.get(id);
  }

  getLobbyState(id: string): LobbyState | undefined {
    return this.lobbies.get(id)?.state;
  }

  getEngine(id: string): GameEngine | null {
    return this.lobbies.get(id)?.engine ?? null;
  }

  findLobbyByPlayer(playerId: string): string | undefined {
    for (const [id, lobby] of this.lobbies) {
      if (lobby.state.players.some(p => p.id === playerId)) return id;
    }
    return undefined;
  }
}
