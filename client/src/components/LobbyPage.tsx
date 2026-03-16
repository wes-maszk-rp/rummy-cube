import { useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useGameStore } from '../store/gameStore';
import socket from '../socket';
import Lobby from './Lobby';
import Game from './Game';
import Notification from './Notification';

export default function LobbyPage() {
  const { lobbyId } = useParams<{ lobbyId: string }>();
  const { lobbyState, gameState, myName, setMyName } = useGameStore();
  const navigate = useNavigate();

  // Handle direct URL access (no name set yet)
  useEffect(() => {
    if (!socket.connected) {
      navigate('/');
    }
  }, []);

  if (!lobbyState && !gameState) {
    return (
      <div className="min-h-screen flex items-center justify-center text-white/40">
        Connecting...
      </div>
    );
  }

  const isInGame = gameState && gameState.phase !== 'waiting';

  return (
    <>
      {isInGame ? <Game /> : <Lobby />}
      <Notification />
    </>
  );
}
