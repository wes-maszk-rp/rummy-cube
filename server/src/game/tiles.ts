import { Tile, TileColor } from '@rummy-cube/shared';

const COLORS: TileColor[] = ['red', 'blue', 'black', 'orange'];

export function createTileBag(): Tile[] {
  const tiles: Tile[] = [];

  for (let copy = 0; copy < 2; copy++) {
    for (const color of COLORS) {
      for (let num = 1; num <= 13; num++) {
        tiles.push({
          id: `${color}-${num}-${copy}`,
          color,
          number: num,
          isJoker: false,
        });
      }
    }
  }

  // Two jokers
  tiles.push({ id: 'joker-0', color: 'red', number: 0, isJoker: true });
  tiles.push({ id: 'joker-1', color: 'black', number: 0, isJoker: true });

  return shuffle(tiles);
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function drawTiles(bag: Tile[], count: number): { drawn: Tile[]; remaining: Tile[] } {
  const drawn = bag.slice(0, count);
  const remaining = bag.slice(count);
  return { drawn, remaining };
}
