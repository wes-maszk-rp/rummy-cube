import { useDroppable } from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Tile } from '@rummy-cube/shared';
import { SortMode } from '../store/gameStore';
import TileComponent from './TileComponent';

// ── Tile display item types ───────────────────────────────────────────────────

type DisplayItem =
  | { kind: 'tile'; tile: Tile }
  | { kind: 'gap'; id: string };

function buildDisplayItems(tiles: Tile[], sortMode: SortMode): DisplayItem[] {
  if (!sortMode || tiles.length === 0) {
    return tiles.map(t => ({ kind: 'tile', tile: t }));
  }
  const items: DisplayItem[] = [];
  for (let i = 0; i < tiles.length; i++) {
    if (i > 0) {
      const prev = tiles[i - 1];
      const curr = tiles[i];
      const isNewGroup =
        sortMode === 'color'
          ? curr.color !== prev.color
          : curr.number !== prev.number;
      if (isNewGroup) {
        items.push({ kind: 'gap', id: `gap-${i}` });
      }
    }
    items.push({ kind: 'tile', tile: tiles[i] });
  }
  return items;
}

// ── Sortable tile ─────────────────────────────────────────────────────────────

function SortableHandTile({
  tile,
  isHighlighted,
  onDoubleClick,
}: {
  tile: Tile;
  isHighlighted?: boolean;
  onDoubleClick?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tile.id,
    data: { type: 'tile', tile, source: 'hand' },
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onDoubleClick={onDoubleClick}
      className="cursor-grab active:cursor-grabbing"
    >
      <TileComponent tile={tile} isHighlighted={isHighlighted} isDragging={isDragging} />
    </div>
  );
}

// ── Hand ──────────────────────────────────────────────────────────────────────

// Tile: w-12 = 48px, gap-1.5 = 6px → 12 tiles = 12*48 + 11*6 = 642px
// Add ~3 group gaps of w-4 (16px each) → ~690px total max
const MAX_ROW_WIDTH = 'max-w-[700px]';

interface Props {
  tiles: Tile[];
  hintTileIds: string[] | null;
  sortMode: SortMode;
  readonly?: boolean;
  onTileDoubleClick?: (tileId: string) => void;
}

export default function Hand({ tiles, hintTileIds, sortMode, readonly = false, onTileDoubleClick }: Props) {
  const { setNodeRef, isOver } = useDroppable({
    id: 'hand',
    data: { type: 'hand' },
  });

  const displayItems = buildDisplayItems(tiles, sortMode);

  return (
    <div
      className={[
        'border-t border-white/10 py-3 min-h-[84px]',
        'flex justify-center items-center transition-colors',
        isOver ? 'bg-white/5' : 'bg-transparent',
      ].join(' ')}
    >
      <div
        ref={setNodeRef}
        className={[
          'flex flex-wrap gap-1.5 justify-center content-start',
          MAX_ROW_WIDTH,
        ].join(' ')}
      >
        {readonly ? (
          displayItems.map(item =>
            item.kind === 'gap' ? (
              <div key={item.id} className="w-4" />
            ) : (
              <TileComponent
                key={item.tile.id}
                tile={item.tile}
                isHighlighted={!!hintTileIds?.includes(item.tile.id)}
              />
            )
          )
        ) : (
          <SortableContext
            items={tiles.map(t => t.id)}
            strategy={horizontalListSortingStrategy}
          >
            {displayItems.map(item =>
              item.kind === 'gap' ? (
                <div key={item.id} className="w-4" />
              ) : (
                <SortableHandTile
                  key={item.tile.id}
                  tile={item.tile}
                  isHighlighted={!!hintTileIds?.includes(item.tile.id)}
                  onDoubleClick={onTileDoubleClick ? () => onTileDoubleClick(item.tile.id) : undefined}
                />
              )
            )}
          </SortableContext>
        )}

        {tiles.length === 0 && (
          <span className="text-white/20 text-sm">Your hand is empty</span>
        )}
      </div>
    </div>
  );
}
