import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import { v4 as uuid } from 'uuid';
import path from 'path';
import {
  ServerToClientEvents,
  ClientToServerEvents,
  ChatMessage,
} from '@rummy-cube/shared';
import { LobbyManager } from './lobby/manager';
import { scheduleBotTurn } from './game/bot';

const app = express();
const httpServer = createServer(app);

// Serve static files in production
if (process.env.NODE_ENV === 'production') {
  const clientPath = path.join(__dirname, '../../client/dist');
  app.use(express.static(clientPath));
}

const io = new Server<ClientToServerEvents, ServerToClientEvents>(httpServer, {
  cors: { origin: '*' },
});

const lobbyManager = new LobbyManager();

// Track which lobby each socket belongs to
const socketLobby = new Map<string, string>();

function broadcastLobbyState(lobbyId: string): void {
  const state = lobbyManager.getLobbyState(lobbyId);
  if (state) io.to(lobbyId).emit('lobby:state', state);
}

function broadcastGameState(lobbyId: string): void {
  const engine = lobbyManager.getEngine(lobbyId);
  if (!engine) return;

  const state = engine.toPublicState();
  io.to(lobbyId).emit('game:state', state);

  // Send each player their private hand
  const sockets = io.sockets.adapter.rooms.get(lobbyId);
  if (sockets) {
    for (const socketId of sockets) {
      const hand = engine.getPlayerHand(socketId);
      if (hand.length > 0 || engine.getPlayer(socketId)) {
        io.to(socketId).emit('game:your-hand', hand);
      }

      // Send initial meld hint for non-meld players
      const hint = engine.getInitialMeldHint(socketId);
      // hint is attached to the game:state as part of player's perspective;
      // we embed it in the hand payload via a custom event alias
      if (hint) {
        // We reuse 'game:your-hand' — client derives hint from hand server-side tiles
        // (hint tile IDs are sent via the PublicGameState players array; see below)
      }
    }
  }

  // Check if it's a bot's turn
  checkBotTurn(lobbyId);
}

function checkBotTurn(lobbyId: string): void {
  const engine = lobbyManager.getEngine(lobbyId);
  if (!engine) return;

  const state = engine.toPublicState();
  if (state.phase !== 'playing') return;

  const currentPlayer = state.players[state.currentPlayerIndex];
  if (!currentPlayer) return;

  if (lobbyManager.isBot(lobbyId, currentPlayer.id)) {
    scheduleBotTurn(engine, currentPlayer.id, () => {
      broadcastGameState(lobbyId);

      // Check win condition
      const newState = engine.toPublicState();
      if (newState.phase === 'finished' && newState.winnerId) {
        const winner = newState.players.find(p => p.id === newState.winnerId);
        io.to(lobbyId).emit('game:over', newState.winnerId, winner?.name ?? 'Unknown');
      }
    });
  }
}

io.on('connection', socket => {
  console.log(`Socket connected: ${socket.id}`);

  // ── Lobby ──────────────────────────────────────────────────────────────

  socket.on('lobby:create', (lobbyName, playerName, cb) => {
    const result = lobbyManager.create(lobbyName, socket.id, playerName);
    if (!result.ok) return cb(false, result.error);

    socket.join(lobbyName.toLowerCase().trim());
    socketLobby.set(socket.id, lobbyName.toLowerCase().trim());
    broadcastLobbyState(lobbyName.toLowerCase().trim());
    cb(true);
  });

  socket.on('lobby:join', (lobbyName, playerName, asSpectator, cb) => {
    const id = lobbyName.toLowerCase().trim();
    const result = lobbyManager.join(id, socket.id, playerName, asSpectator);
    if (!result.ok) return cb(false, result.error);

    socket.join(id);
    socketLobby.set(socket.id, id);

    const engine = lobbyManager.getEngine(id);
    if (engine) {
      // Game in progress — send current state
      socket.emit('game:state', engine.toPublicState());
      socket.emit('game:your-hand', engine.getPlayerHand(socket.id));
    } else {
      broadcastLobbyState(id);
    }
    cb(true);
  });

  socket.on('lobby:update-settings', settings => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;
    lobbyManager.updateSettings(lobbyId, socket.id, settings);
    broadcastLobbyState(lobbyId);
  });

  socket.on('lobby:add-bot', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const result = lobbyManager.addBot(lobbyId, socket.id);
    if (!result.ok) {
      socket.emit('error', result.error!);
      return;
    }
    broadcastLobbyState(lobbyId);
  });

  socket.on('lobby:remove-bot', (botId: string) => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    if (lobbyManager.removeBot(lobbyId, socket.id, botId)) {
      broadcastLobbyState(lobbyId);
    }
  });

  socket.on('lobby:start-game', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const result = lobbyManager.startGame(lobbyId, socket.id);
    if (!result.ok) {
      socket.emit('error', result.error!);
      return;
    }

    const engine = result.engine!;

    engine.onStateChange = () => broadcastGameState(lobbyId);
    engine.onTurnTimeout = (playerId) => {
      // onStateChange already fires; optionally notify specific player
    };

    broadcastGameState(lobbyId);
  });

  // ── Game actions ───────────────────────────────────────────────────────

  socket.on('game:submit-turn', proposedBoard => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const engine = lobbyManager.getEngine(lobbyId);
    if (!engine) return;

    const result = engine.submitTurn(socket.id, proposedBoard);
    if (!result.ok) {
      socket.emit('error', result.error ?? 'Invalid move');
      broadcastGameState(lobbyId); // broadcast reverted state
    }

    // Check win
    const state = engine.toPublicState();
    if (state.phase === 'finished' && state.winnerId) {
      const winner = state.players.find(p => p.id === state.winnerId);
      io.to(lobbyId).emit('game:over', state.winnerId, winner?.name ?? 'Unknown');
    }
  });

  socket.on('game:draw-tile', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const engine = lobbyManager.getEngine(lobbyId);
    if (!engine) return;

    engine.drawTile(socket.id);
  });

  socket.on('game:pause', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const engine = lobbyManager.getEngine(lobbyId);
    engine?.pauseGame(socket.id);
  });

  socket.on('game:resume', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const engine = lobbyManager.getEngine(lobbyId);
    engine?.resumeGame(socket.id);
  });

  socket.on('game:restart', () => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const result = lobbyManager.restartGame(lobbyId, socket.id);
    if (!result.ok) {
      socket.emit('error', result.error!);
      return;
    }

    const engine = result.engine!;
    engine.onStateChange = () => broadcastGameState(lobbyId);
    engine.onTurnTimeout = () => broadcastGameState(lobbyId);

    broadcastGameState(lobbyId);
    checkBotTurn(lobbyId);
  });

  // ── Chat ───────────────────────────────────────────────────────────────

  socket.on('chat:send', text => {
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    const lobby = lobbyManager.getLobby(lobbyId);
    const player = lobby?.state.players.find(p => p.id === socket.id);
    if (!player) return;

    const msg: ChatMessage = {
      id: uuid(),
      playerId: socket.id,
      playerName: player.name,
      text: text.slice(0, 300),
      timestamp: Date.now(),
    };

    io.to(lobbyId).emit('chat:message', msg);
  });

  // ── Disconnect ─────────────────────────────────────────────────────────

  socket.on('disconnect', () => {
    console.log(`Socket disconnected: ${socket.id}`);
    const lobbyId = socketLobby.get(socket.id);
    if (!lobbyId) return;

    socketLobby.delete(socket.id);
    lobbyManager.leave(lobbyId, socket.id);

    const engine = lobbyManager.getEngine(lobbyId);
    if (engine) {
      broadcastGameState(lobbyId);
    } else {
      broadcastLobbyState(lobbyId);
    }
  });
});

// Catch-all for client-side routing (must be after socket.io setup)
if (process.env.NODE_ENV === 'production') {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../../client/dist/index.html'));
  });
}

const PORT = process.env.PORT ?? 3001;
httpServer.listen(PORT, () => {
  console.log(`Rummy Cube server running on port ${PORT}`);
});
