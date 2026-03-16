import { useEffect } from 'react';
import { useGameStore } from '../store/gameStore';

export default function Notification() {
  const { notification, setNotification } = useGameStore();

  useEffect(() => {
    if (!notification) return;
    const t = setTimeout(() => setNotification(null), 4000);
    return () => clearTimeout(t);
  }, [notification]);

  if (!notification) return null;

  return (
    <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 bg-[#1e2130] border border-white/20 rounded-xl px-6 py-3 text-white/80 text-sm shadow-xl">
      {notification}
    </div>
  );
}
