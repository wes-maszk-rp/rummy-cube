import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import socket from '../socket';
import { useGameStore } from '../store/gameStore';

export default function Home() {
  const [playerName, setPlayerName] = useState('');
  const [lobbyName, setLobbyName] = useState('');
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const { setMyName } = useGameStore();
  const navigate = useNavigate();

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!playerName.trim() || !lobbyName.trim()) return;

    setLoading(true);
    setError('');
    setMyName(playerName.trim());

    const cleanLobby = lobbyName.trim().toLowerCase().replace(/\s+/g, '-');

    if (mode === 'create') {
      socket.emit('lobby:create', cleanLobby, playerName.trim(), (ok, err) => {
        setLoading(false);
        if (!ok) setError(err ?? 'Failed to create lobby');
        else navigate(`/${cleanLobby}`);
      });
    } else {
      socket.emit('lobby:join', cleanLobby, playerName.trim(), false, (ok, err) => {
        setLoading(false);
        if (!ok) setError(err ?? 'Failed to join lobby');
        else navigate(`/${cleanLobby}`);
      });
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <h1 className="text-4xl font-light tracking-widest text-center mb-12 text-white/90">
          RUMMY CUBE
        </h1>

        <div className="flex mb-6 border border-white/10 rounded-lg overflow-hidden">
          <button
            className={`flex-1 py-2 text-sm transition-colors ${
              mode === 'create' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'
            }`}
            onClick={() => setMode('create')}
          >
            Create Lobby
          </button>
          <button
            className={`flex-1 py-2 text-sm transition-colors ${
              mode === 'join' ? 'bg-white/10 text-white' : 'text-white/40 hover:text-white/60'
            }`}
            onClick={() => setMode('join')}
          >
            Join Lobby
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-white/30 transition-colors"
            placeholder="Your name"
            value={playerName}
            onChange={e => setPlayerName(e.target.value)}
            maxLength={20}
            autoFocus
          />
          <input
            className="w-full bg-white/5 border border-white/10 rounded-lg px-4 py-3 text-white placeholder-white/30 focus:outline-none focus:border-white/30 transition-colors"
            placeholder={mode === 'create' ? 'Lobby name' : 'Enter lobby name'}
            value={lobbyName}
            onChange={e => setLobbyName(e.target.value)}
            maxLength={30}
          />

          {error && <p className="text-red-400 text-sm">{error}</p>}

          <button
            type="submit"
            disabled={loading || !playerName.trim() || !lobbyName.trim()}
            className="w-full py-3 bg-white/10 hover:bg-white/20 disabled:opacity-40 disabled:cursor-not-allowed rounded-lg text-white transition-colors text-sm tracking-wide"
          >
            {loading ? '...' : mode === 'create' ? 'Create' : 'Join'}
          </button>
        </form>

        <p className="text-center text-white/20 text-xs mt-8">
          Share the URL to invite friends
        </p>
      </div>
    </div>
  );
}
