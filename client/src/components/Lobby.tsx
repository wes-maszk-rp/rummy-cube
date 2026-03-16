import { useState } from 'react';
import { useGameStore } from '../store/gameStore';
import socket from '../socket';

export default function Lobby() {
  const { lobbyState, myId } = useGameStore();
  const [penalty, setPenalty] = useState(false);
  const [penaltyCount, setPenaltyCount] = useState(3);
  const [turnTime, setTurnTime] = useState(45);

  if (!lobbyState) return null;

  const isHost = lobbyState.hostId === myId;
  const activePlayers = lobbyState.players.filter(p => !p.isSpectator);
  const canStart = isHost && activePlayers.length >= 1;
  const isSolo = activePlayers.length === 1;

  const lobbyUrl = window.location.href;

  function updateSettings() {
    socket.emit('lobby:update-settings', {
      penaltyOnInvalidMove: penalty,
      penaltyTileCount: penaltyCount,
      turnTimeSeconds: turnTime,
    });
  }

  function startGame() {
    socket.emit('lobby:start-game');
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-md">
        <h1 className="text-3xl font-light tracking-widest text-center mb-2 text-white/90">
          RUMMY CUBE
        </h1>
        <p className="text-center text-white/30 text-sm mb-10">
          lobby: <span className="text-white/60">{lobbyState.id}</span>
        </p>

        {/* Invite URL */}
        <div
          className="bg-white/5 border border-white/10 rounded-lg px-4 py-3 mb-8 cursor-pointer hover:bg-white/10 transition-colors"
          onClick={() => navigator.clipboard.writeText(lobbyUrl)}
          title="Click to copy"
        >
          <p className="text-white/30 text-xs mb-1">Invite link (click to copy)</p>
          <p className="text-white/70 text-sm truncate">{lobbyUrl}</p>
        </div>

        {/* Player list */}
        <div className="mb-8">
          <h2 className="text-white/40 text-xs tracking-widest mb-3">PLAYERS ({activePlayers.length}/6)</h2>
          <div className="space-y-2">
            {lobbyState.players.map(p => {
              const isBot = p.id.startsWith('bot-');
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between bg-white/5 rounded-lg px-4 py-3"
                >
                  <span className={`text-sm ${isBot ? 'text-cyan-400/80' : 'text-white/80'}`}>
                    {isBot && '🤖 '}{p.name}
                  </span>
                  <div className="flex items-center gap-2">
                    {p.isSpectator && (
                      <span className="text-white/30 text-xs">spectator</span>
                    )}
                    {lobbyState.hostId === p.id && (
                      <span className="text-white/40 text-xs">host</span>
                    )}
                    {p.id === myId && (
                      <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
                    )}
                    {isBot && isHost && (
                      <button
                        onClick={() => socket.emit('lobby:remove-bot', p.id)}
                        className="text-white/30 hover:text-red-400 text-xs ml-2"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {activePlayers.length === 0 && (
              <p className="text-white/20 text-sm text-center py-4">Waiting for players...</p>
            )}
          </div>

          {/* Add bot button */}
          {isHost && activePlayers.length < 6 && (
            <button
              onClick={() => socket.emit('lobby:add-bot')}
              className="mt-3 w-full py-2 text-sm text-cyan-400/70 hover:text-cyan-400 bg-cyan-400/5 hover:bg-cyan-400/10 border border-cyan-400/20 rounded-lg transition-colors"
            >
              + Add Bot
            </button>
          )}
        </div>

        {/* Settings (host only) */}
        {isHost && (
          <div className="mb-8 border border-white/10 rounded-lg p-4 space-y-4">
            <h2 className="text-white/40 text-xs tracking-widest">SETTINGS</h2>

            <div className="flex items-center justify-between">
              <span className="text-white/60 text-base">Turn timer (seconds)</span>
              <input
                type="number"
                min={15}
                max={120}
                value={turnTime}
                onChange={e => setTurnTime(Number(e.target.value))}
                onBlur={updateSettings}
                className="w-20 bg-white/5 border border-white/20 rounded-lg px-3 py-2 text-white text-base text-right focus:outline-none focus:border-white/40"
              />
            </div>

            <div className="flex items-center justify-between">
              <span className="text-white/60 text-base">Penalty for invalid move</span>
              <button
                onClick={() => { setPenalty(p => !p); updateSettings(); }}
                className={`w-12 h-6 rounded-full transition-colors ${penalty ? 'bg-white/40' : 'bg-white/10'}`}
              >
                <span
                  className={`block w-5 h-5 bg-white rounded-full mx-0.5 transition-transform ${penalty ? 'translate-x-6' : 'translate-x-0'}`}
                />
              </button>
            </div>

            {penalty && (
              <div className="flex items-center justify-between">
                <span className="text-white/60 text-base">Penalty tile count</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  value={penaltyCount}
                  onChange={e => setPenaltyCount(Number(e.target.value))}
                  onBlur={updateSettings}
                  className="w-20 bg-white/5 border border-white/20 rounded-lg px-3 py-2 text-white text-base text-right focus:outline-none focus:border-white/40"
                />
              </div>
            )}
          </div>
        )}

        {/* Start button */}
        <button
          onClick={startGame}
          disabled={!canStart}
          className="w-full py-4 bg-white/15 hover:bg-white/25 disabled:opacity-30 disabled:cursor-not-allowed border border-white/30 rounded-lg text-white transition-colors text-base tracking-wide font-medium"
        >
          {isHost
            ? isSolo
              ? 'Start Solo (Testing)'
              : 'Start Game'
            : 'Waiting for host to start...'}
        </button>
      </div>
    </div>
  );
}
