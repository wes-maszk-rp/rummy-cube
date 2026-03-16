import { Tile } from '@rummy-cube/shared';

interface Props {
  tile: Tile;
  isHighlighted?: boolean;
  isInvalid?: boolean;
  isDragging?: boolean;
  isGhost?: boolean;
  style?: React.CSSProperties;
}

const COLOR_CLASSES: Record<string, string> = {
  red: 'text-red-500',
  blue: 'text-blue-400',
  black: 'text-white',
  orange: 'text-orange-400',
};

export default function TileComponent({ tile, isHighlighted, isInvalid, isDragging, isGhost, style }: Props) {
  // For jokers, display as the tile they represent
  const displayColor = tile.isJoker ? tile.jokerRepresents?.color ?? tile.color : tile.color;
  const displayNumber = tile.isJoker ? tile.jokerRepresents?.number ?? '★' : tile.number;
  const colorClass = COLOR_CLASSES[displayColor] ?? 'text-white';

  // Border style: invalid > highlighted > joker > default
  let borderStyle = 'border-white/10';
  if (tile.isJoker) borderStyle = 'border-yellow-400/60 shadow-joker';
  if (isHighlighted && !tile.isJoker) borderStyle = 'border-yellow-300/80 shadow-[0_0_8px_1px_rgba(253,224,71,0.4)]';
  if (isInvalid) borderStyle = 'border-red-500/80 shadow-[0_0_8px_2px_rgba(239,68,68,0.4)]';

  return (
    <div
      style={style}
      className={[
        'relative select-none',
        'w-12 h-16 rounded-lg',
        'flex items-center justify-center',
        'font-bold text-xl leading-none',
        'bg-[#1e2130] border',
        borderStyle,
        isDragging ? 'opacity-0' : '',
        isGhost ? 'opacity-30' : '',
        colorClass,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {displayNumber}
      {tile.isJoker && (
        <span className="absolute bottom-0.5 right-1 text-[8px] text-yellow-400/70 font-normal leading-none">
          J
        </span>
      )}
    </div>
  );
}
