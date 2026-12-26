import { useState, type HTMLAttributes } from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { cn, selectedChoice } from '../ui';

type Props = {
  names: string[];
  dealerIndex: number;
  onDealer: (index: number) => void;
  onReorder: (from: number, to: number) => void;
  disabled: boolean;
};

export function DealerSeatList({
  names,
  dealerIndex,
  onDealer,
  onReorder,
  disabled,
}: Props) {
  const [activeId, setActiveId] = useState<string | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  function handleDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    const overId = event.over?.id;
    const fromId = String(event.active.id);
    setActiveId(null);
    if (overId == null) return;
    const from = names.indexOf(fromId);
    const to = names.indexOf(String(overId));
    if (from < 0 || to < 0 || from === to) return;
    onReorder(from, to);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      modifiers={[restrictToVerticalAxis]}
      onDragStart={handleDragStart}
      onDragCancel={() => setActiveId(null)}
      onDragEnd={handleDragEnd}
    >
      <SortableContext items={names} strategy={verticalListSortingStrategy}>
        <div className="flex flex-col gap-2" role="radiogroup" aria-label="First dealer">
          {names.map((name, i) => (
            <SortableSeat
              key={name}
              name={name}
              selected={dealerIndex === i}
              dragging={activeId === name}
              disabled={disabled}
              onSelect={() => onDealer(i)}
            />
          ))}
        </div>
      </SortableContext>
      <DragOverlay>
        {activeId ? (
          <SeatCard name={activeId} selected={names[dealerIndex] === activeId} lifted />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function SortableSeat({
  name,
  selected,
  dragging,
  disabled,
  onSelect,
}: {
  name: string;
  selected: boolean;
  dragging: boolean;
  disabled: boolean;
  onSelect: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: name, disabled });

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
    >
      <div className={cn((isDragging || dragging) && 'opacity-25')}>
        <SeatCard
          name={name}
          selected={selected}
          onSelect={onSelect}
          disabled={disabled}
          handleProps={{ ...attributes, ...listeners }}
        />
      </div>
    </div>
  );
}

function SeatCard({
  name,
  selected,
  lifted,
  onSelect,
  handleProps,
  disabled,
}: {
  name: string;
  selected: boolean;
  lifted?: boolean;
  onSelect?: () => void;
  handleProps?: HTMLAttributes<HTMLButtonElement>;
  disabled?: boolean;
}) {
  return (
    <div
      aria-hidden={lifted}
      className={cn(
        'flex min-h-stepper w-full touch-pan-y items-center gap-2 rounded-btn border py-1 pl-3.5 text-left text-grey-900 phone-land:py-0.5 phone-land:@max-sm:gap-0 phone-land:@max-sm:pl-2',
        selected ? selectedChoice : 'border-line bg-surface hover:border-mint-line',
        lifted && 'cursor-grabbing shadow-float',
      )}
    >
      <label className="flex min-h-tap min-w-0 flex-1 cursor-pointer touch-pan-y items-center gap-3 phone-land:@max-sm:gap-1.5">
        <input
          type="radio"
          name={lifted ? undefined : 'dealer'}
          value={name}
          disabled={disabled || lifted}
          checked={selected}
          autoFocus={selected && !lifted}
          onClick={(event) => event.currentTarget.focus()}
          onChange={onSelect}
          className="size-5 shrink-0 scroll-my-4 cursor-pointer accent-accent not-focus-visible:outline-none"
        />
        <span className={cn('min-w-0 flex-1 truncate text-md font-semibold', selected && 'font-bold')}>
          {name}
        </span>
      </label>
      <button
        type="button"
        className="flex min-h-11 w-11 shrink-0 cursor-grab flex-col items-center justify-center gap-0.5 self-stretch border-0 bg-transparent p-0 touch-none active:cursor-grabbing"
        aria-label={`Reorder ${name}`}
        disabled={disabled || lifted}
        {...handleProps}
      >
        <GripVertical size={20} className="text-muted" aria-hidden />
      </button>
    </div>
  );
}
