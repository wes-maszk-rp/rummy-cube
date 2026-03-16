// Simple sound effects using Web Audio API

let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

function playTone(frequency: number, duration: number, type: OscillatorType = 'sine', volume = 0.3) {
  try {
    const ctx = getAudioContext();
    const oscillator = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, ctx.currentTime);

    gainNode.gain.setValueAtTime(volume, ctx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + duration);

    oscillator.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscillator.start(ctx.currentTime);
    oscillator.stop(ctx.currentTime + duration);
  } catch {
    // Audio not supported or blocked
  }
}

export function playTilePlaceSound() {
  playTone(800, 0.08, 'sine', 0.15);
}

export function playTurnStartSound() {
  playTone(440, 0.1, 'sine', 0.2);
  setTimeout(() => playTone(550, 0.1, 'sine', 0.2), 100);
}

export function playWinSound() {
  const notes = [523, 659, 784, 1047]; // C, E, G, C (octave)
  notes.forEach((freq, i) => {
    setTimeout(() => playTone(freq, 0.3, 'sine', 0.25), i * 150);
  });
}

export function playLoseSound() {
  playTone(300, 0.3, 'sine', 0.2);
  setTimeout(() => playTone(250, 0.4, 'sine', 0.2), 200);
}

export function playInvalidSound() {
  playTone(200, 0.15, 'square', 0.15);
}

export function playDrawSound() {
  playTone(600, 0.05, 'sine', 0.1);
}
