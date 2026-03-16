import { useEffect, useState } from 'react';

interface Props {
  endsAt: number;
}

export default function Timer({ endsAt }: Props) {
  const [remaining, setRemaining] = useState(0);

  useEffect(() => {
    function update() {
      setRemaining(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    }

    update();
    const interval = setInterval(update, 250);
    return () => clearInterval(interval);
  }, [endsAt]);

  const isUrgent = remaining <= 10;

  return (
    <div
      className={`text-2xl font-light tabular-nums transition-colors ${
        isUrgent ? 'text-red-400' : 'text-white/60'
      }`}
    >
      {remaining}s
    </div>
  );
}
