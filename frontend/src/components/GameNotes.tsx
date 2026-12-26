import { FormEvent, useEffect, useState } from 'react';
import { NotebookPen, Pencil, Plus } from 'lucide-react';
import type { GameNote } from '../api';
import { toUserMessage } from '../api/errors';
import {
  MAX_NOTE_LENGTH,
  MAX_NOTES_PER_GAME,
  createGameNote,
} from '../offline/notes';
import { Button, cn, EmptyState, IconButton, list, Notice, stack, stackSm, TextArea } from '../ui';

type Props = {
  notes: GameNote[];
  readOnly?: boolean;
  onSave: (notes: GameNote[]) => Promise<void>;
};

export function GameNotes({ notes, readOnly = false, onSave }: Props) {
  const [items, setItems] = useState(notes);
  const [draft, setDraft] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saving || editingId) return;
    setItems(notes);
  }, [notes, saving, editingId]);

  async function commit(next: GameNote[], onSaved: () => void) {
    setSaving(true);
    setError(null);
    try {
      await onSave(next);
      setItems(next);
      onSaved();
    } catch (e) {
      setError(toUserMessage(e, 'Failed to save notes'));
    } finally {
      setSaving(false);
    }
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    const text = draft.trim();
    if (!text || saving) return;
    if (items.length >= MAX_NOTES_PER_GAME) {
      setError(`At most ${MAX_NOTES_PER_GAME} notes`);
      return;
    }
    await commit([createGameNote(text), ...items], () => setDraft(''));
  }

  async function saveEdit() {
    if (!editingId || saving) return;
    const text = editText.trim();
    if (!text) {
      setError('Note cannot be empty');
      return;
    }
    const now = new Date().toISOString();
    await commit(
      items.map((n) => n.id === editingId ? { ...n, text, updatedAt: now } : n),
      cancelEdit,
    );
  }

  function startEdit(note: GameNote) {
    setError(null);
    setEditingId(note.id);
    setEditText(note.text);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditText('');
    setError(null);
  }

  const canAdd =
    !editingId &&
    draft.trim().length > 0 &&
    items.length < MAX_NOTES_PER_GAME;

  return (
    <div className={stack}>
      {!readOnly && (
        <form className="flex shrink-0 flex-col gap-2 phone-land:flex-row phone-land:items-end" onSubmit={addNote}>
          <TextArea
            aria-label="New note"
            className="min-h-notes phone-land:min-h-16 phone-land:flex-1"
            value={draft}
            maxLength={MAX_NOTE_LENGTH}
            rows={2}
            placeholder="Write a note…"
            disabled={saving || editingId != null}
            onChange={(e) => {
              setDraft(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void addNote(e);
              }
            }}
          />
          <div className="flex justify-end">
            <Button
              type="submit"
              kind="primary"
              disabled={saving || !canAdd}
            >
              <Plus size={17} aria-hidden />
              {saving && !editingId ? 'Saving…' : 'Add note'}
            </Button>
          </div>
        </form>
      )}

      {error && !editingId && <Notice reveal>{error}</Notice>}

      <div className="shrink-0">
        {items.length === 0 ? (
          <EmptyState icon={NotebookPen}>No notes yet.</EmptyState>
        ) : (
          <div className={list}>
            {items.map((note) => {
              const editing = editingId === note.id;
              return (
                <div
                  key={note.id}
                  className="flex min-w-0 items-start gap-2 border-b border-line px-4 py-3 last:border-b-0"
                >
                  {editing ? (
                    <div className={cn(stackSm, 'flex-1')}>
                      <TextArea
                        label="Edit note"
                        className="min-h-notes"
                        value={editText}
                        maxLength={MAX_NOTE_LENGTH}
                        rows={3}
                        disabled={saving}
                        autoFocus
                        onChange={(e) => {
                          setEditText(e.target.value);
                          setError(null);
                        }}
                        onKeyDown={(e) => {
                          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                            e.preventDefault();
                            void saveEdit();
                          }
                          if (e.key === 'Escape') cancelEdit();
                        }}
                      />
                      {error && <Notice reveal>{error}</Notice>}
                      <div className="flex items-center justify-end gap-2">
                        <Button
                          kind="ghost"
                          size="sm"
                          disabled={saving}
                          onClick={cancelEdit}
                        >
                          Cancel
                        </Button>
                        <Button
                          kind="primary"
                          size="sm"
                          disabled={saving || !editText.trim()}
                          onClick={() => void saveEdit()}
                        >
                          {saving ? 'Saving…' : 'Save'}
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="min-w-0 flex-1 self-center leading-relaxed wrap-anywhere whitespace-pre-wrap">
                        {note.text}
                      </p>
                      {!readOnly && (
                        <IconButton
                          plain label="Edit note" icon={Pencil}
                          disabled={saving || editingId != null}
                          onClick={() => startEdit(note)}
                        />
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
