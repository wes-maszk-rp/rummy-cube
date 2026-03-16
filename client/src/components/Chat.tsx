import { useState, useEffect, useRef } from 'react';
import { useGameStore } from '../store/gameStore';
import socket from '../socket';

export default function Chat() {
  const { messages, myId } = useGameStore();
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const bottomRef = useRef<HTMLDivElement>(null);
  const prevCount = useRef(messages.length);

  useEffect(() => {
    if (open) {
      setUnread(0);
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (messages.length > prevCount.current) {
      setUnread(n => n + (messages.length - prevCount.current));
    }
    prevCount.current = messages.length;
  }, [messages, open]);

  function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    socket.emit('chat:send', text.trim());
    setText('');
  }

  return (
    <div className="fixed bottom-4 right-4 z-20">
      {open && (
        <div className="mb-2 w-72 bg-[#1a1d2e] border border-white/10 rounded-xl overflow-hidden flex flex-col shadow-xl">
          <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
            <span className="text-white/50 text-xs tracking-wide">CHAT</span>
            <button onClick={() => setOpen(false)} className="text-white/30 hover:text-white/60 text-lg leading-none">
              ×
            </button>
          </div>
          <div className="flex-1 overflow-y-auto max-h-64 p-3 space-y-2">
            {messages.map(msg => (
              <div key={msg.id}>
                <span
                  className={`text-xs font-medium ${msg.playerId === myId ? 'text-white/70' : 'text-white/40'}`}
                >
                  {msg.playerName}
                </span>
                <p className="text-white/80 text-sm">{msg.text}</p>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>
          <form onSubmit={send} className="border-t border-white/10 flex">
            <input
              className="flex-1 bg-transparent px-3 py-2 text-sm text-white placeholder-white/20 focus:outline-none"
              placeholder="Message..."
              value={text}
              onChange={e => setText(e.target.value)}
              maxLength={300}
            />
            <button
              type="submit"
              disabled={!text.trim()}
              className="px-3 text-white/40 hover:text-white/70 disabled:opacity-30 transition-colors text-sm"
            >
              Send
            </button>
          </form>
        </div>
      )}

      <button
        onClick={() => setOpen(o => !o)}
        className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 border border-white/10 flex items-center justify-center text-white/60 transition-colors relative"
      >
        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
          />
        </svg>
        {!open && unread > 0 && (
          <span className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full text-[10px] flex items-center justify-center text-white">
            {unread}
          </span>
        )}
      </button>
    </div>
  );
}
