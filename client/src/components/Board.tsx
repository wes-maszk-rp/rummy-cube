import { useDroppable } from '@dnd-kit/core';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { TileSet, Tile } from '@rummy-cube/shared';
import { SetPosition } from '../store/gameStore';
import TileComponent from './TileComponent';

// ── Helpers ───────────────────────────────────────────────────────────────────

const GRID_PADDING = 2;
const CELL_WIDTH = 56;
const CELL_HEIGHT = 76;

function computeGridBounds(
  sets: TileSet[],
  positions: Map<string, SetPosition>
): { rows: number; cols: number; offsetRow: number; offsetCol: number } {
  if (sets.length === 0) {
    return { rows: GRID_PADDING * 2 + 3, cols: GRID_PADDING * 2 + 8, offsetRow: 0, offsetCol: 0 };
  }

  let minRow = Infinity, maxRow = 0, minCol = Infinity, maxCol = 0;

  for (const set of sets) {
    const pos = positions.get(set.id);
    if (!pos) continue;
    minRow = Math.min(minRow, pos.row);
    maxRow = Math.max(maxRow, pos.row);
    minCol = Math.min(minCol, pos.col);
    maxCol = Math.max(maxCol, pos.col + set.tiles.length - 1);
  }

  return {
    rows: maxRow - minRow + 1 + GRID_PADDING * 2,
    cols: maxCol - minCol + 1 + GRID_PADDING * 2,
    offsetRow: minRow - GRID_PADDING,
    offsetCol: minCol - GRID_PADDING,
  };
}

function buildTileMap(
  sets: TileSet[],
  positions: Map<string, SetPosition>
): Map<string, { tile: Tile; setId: string; indexInSet: number }> {
  const map = new Map<string, { tile: Tile; setId: string; indexInSet: number }>();
  for (const set of sets) {
    const pos = positions.get(set.id);
    if (!pos) continue;
    set.tiles.forEach((tile, index) => {
      map.set(`${pos.row}-${pos.col + index}`, { tile, setId: set.id, indexInSet: index });
    });
  }
  return map;
}

// ── Draggable tile in grid ────────────────────────────────────────────────────

function DraggableTile({
  tile,
  row,
  col,
  setId,
  indexInSet,
  isHighlighted,
  isInvalid,
  onDoubleClick,
}: {
  tile: Tile;
  row: number;
  col: number;
  setId: string;
  indexInSet: number;
  isHighlighted?: boolean;
  isInvalid?: boolean;
  onDoubleClick?: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: tile.id,
    data: { type: 'tile', tile, setId, indexInSet, gridPos: { row, col } },
  });

  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      onDoubleClick={onDoubleClick}
      className="cursor-grab active:cursor-grabbing flex items-center justify-center"
    >
      <TileComponent tile={tile} isHighlighted={isHighlighted} isInvalid={isInvalid} isDragging={isDragging} />
    </div>
  );
}

// ── Empty droppable cell ──────────────────────────────────────────────────────

function EmptyCell({ row, col }: { row: number; col: number }) {
  const { setNodeRef, isOver } = useDroppable({
    id: `cell-${row}-${col}`,
    data: { type: 'grid-cell', row, col },
  });

  return (
    <div
      ref={setNodeRef}
      className={[
        'border border-white/5 rounded transition-colors',
        isOver ? 'bg-white/10 border-white/20' : 'bg-transparent',
      ].join(' ')}
    />
  );
}

// ── Board ─────────────────────────────────────────────────────────────────────

interface Props {
  sets: TileSet[];
  positions: Map<string, SetPosition>;
  hintTileIds: string[] | null;
  invalidSetIds?: Set<string>;
  readonly?: boolean;
  onTileDoubleClick?: (tileId: string) => void;
}

export default function Board({ sets, positions, hintTileIds, invalidSetIds, readonly = false, onTileDoubleClick }: Props) {
  const { rows, cols, offsetRow, offsetCol } = computeGridBounds(sets, positions);
  const tileMap = buildTileMap(sets, positions);

  // Generate all cells
  const cells: React.ReactNode[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const actualRow = r + offsetRow;
      const actualCol = c + offsetCol;
      const key = `${actualRow}-${actualCol}`;
      const tileInfo = tileMap.get(key);

      if (tileInfo) {
        const isInvalid = invalidSetIds?.has(tileInfo.setId);
        if (readonly) {
          cells.push(
            <div key={key} className="flex items-center justify-center">
              <TileComponent
                tile={tileInfo.tile}
                isHighlighted={!!hintTileIds?.includes(tileInfo.tile.id)}
                isInvalid={isInvalid}
              />
            </div>
          );
        } else {
          cells.push(
            <DraggableTile
              key={key}
              tile={tileInfo.tile}
              row={actualRow}
              col={actualCol}
              setId={tileInfo.setId}
              indexInSet={tileInfo.indexInSet}
              isHighlighted={!!hintTileIds?.includes(tileInfo.tile.id)}
              isInvalid={isInvalid}
              onDoubleClick={onTileDoubleClick ? () => onTileDoubleClick(tileInfo.tile.id) : undefined}
            />
          );
        }
      } else {
        cells.push(
          readonly ? (
            <div key={key} className="border border-white/5 rounded" />
          ) : (
            <EmptyCell key={key} row={actualRow} col={actualCol} />
          )
        );
      }
    }
  }

  return (
    <div className="flex-1 overflow-auto flex items-center justify-center p-4">
      <div
        className="grid gap-x-1 gap-y-3"
        style={{
          gridTemplateColumns: `repeat(${cols}, ${CELL_WIDTH}px)`,
          gridTemplateRows: `repeat(${rows}, ${CELL_HEIGHT}px)`,
        }}
      >
        {cells}
      </div>
    </div>
  );
}
