import { useEffect } from 'react';
import { Routes, Route, useNavigate } from 'react-router-dom';
import socket from './socket';
import { useGameStore } from './store/gameStore';
import Home from './components/Home';
import LobbyPage from './components/LobbyPage';

export default function App() {
  const { setMyId, setLobbyState, setGameState, setMyHand, addMessage, setNotification } =
    useGameStore();
  const navigate = useNavigate();

  useEffect(() => {
    socket.connect();

    socket.on('connect', () => setMyId(socket.id!));

    socket.on('lobby:state', state => {
      setLobbyState(state);
      // Navigate to lobby route if not already there
      navigate(`/${state.id}`, { replace: true });
    });

    socket.on('lobby:error', msg => setNotification(msg));

    socket.on('game:state', state => setGameState(state));

    socket.on('game:your-hand', hand => setMyHand(hand));

    socket.on('game:over', (winnerId, winnerName) => {
      setNotification(`${winnerName} wins!`);
    });

    socket.on('chat:message', msg => addMessage(msg));

    socket.on('error', msg => setNotification(msg));

    return () => {
      socket.off('connect');
      socket.off('lobby:state');
      socket.off('lobby:error');
      socket.off('game:state');
      socket.off('game:your-hand');
      socket.off('game:over');
      socket.off('chat:message');
      socket.off('error');
    };
  }, []);

  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/:lobbyId" element={<LobbyPage />} />
    </Routes>
  );
}
