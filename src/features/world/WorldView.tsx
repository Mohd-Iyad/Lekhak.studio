import React, { useState } from 'react';
import { useAppStore } from '../../stores/useAppStore';
import * as db from '../../services/db';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Plus, Trash2, Users, MapPin } from 'lucide-react';

type Kind = 'characters' | 'locations';

interface Draft {
  id?: string;
  name: string;
  description: string;
  /** Personality for characters; details for locations. */
  extraA: string;
  /** Background for characters; unused for locations. */
  extraB: string;
}

const EMPTY: Draft = { name: '', description: '', extraA: '', extraB: '' };

/** Characters and locations for the open book. */
export const WorldView: React.FC = () => {
  const { activeBook, characters, locations, loadSecondaryEntities, notify } = useAppStore();
  const [kind, setKind] = useState<Kind>('characters');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<{ id: string; name: string; kind: Kind } | null>(null);

  if (!activeBook) return null;
  const items = kind === 'characters' ? characters : locations;

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || !draft.name.trim()) return;
    try {
      if (kind === 'characters') {
        await db.saveCharacter({ id: draft.id, book_id: activeBook.id, name: draft.name.trim(), description: draft.description.trim(), personality: draft.extraA.trim(), background: draft.extraB.trim() });
      } else {
        await db.saveLocation({ id: draft.id, book_id: activeBook.id, name: draft.name.trim(), description: draft.description.trim(), details: draft.extraA.trim() });
      }
      setDraft(null);
      await loadSecondaryEntities(activeBook.id);
    } catch (err) {
      notify('error', `That could not be saved. ${String(err)}`);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      if (toDelete.kind === 'characters') await db.deleteCharacter(toDelete.id);
      else await db.deleteLocation(toDelete.id);
      setToDelete(null);
      await loadSecondaryEntities(activeBook.id);
    } catch (err) {
      notify('error', `${toDelete.name} could not be deleted. ${String(err)}`);
    }
  };

  const singular = kind === 'characters' ? 'Character' : 'Location';
  const Icon = kind === 'characters' ? Users : MapPin;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1080px] px-8 py-8">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight">World-building</h1>
            <p className="mt-1 text-[13px] text-muted">{characters.length} characters · {locations.length} locations</p>
          </div>
          <button type="button" onClick={() => setDraft({ ...EMPTY })} className="ls-btn ls-btn-primary h-9">
            <Plus className="h-4 w-4" />
            <span>New {singular}</span>
          </button>
        </div>

        <div className="mb-5 flex gap-6 border-b border-line" role="tablist" aria-label="World-building">
          {(['characters', 'locations'] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => { setKind(k); setDraft(null); }} className="ls-tab">
              {k === 'characters' ? 'Cast' : 'Locations'}
            </button>
          ))}
        </div>

        {draft && (
          <form onSubmit={save} className="ls-card mb-5 grid grid-cols-1 gap-3 p-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label className="ls-label" htmlFor="wb-name">Name *</label>
              <input id="wb-name" required value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className="ls-input" autoFocus />
            </div>
            <div className="md:col-span-2">
              <label className="ls-label" htmlFor="wb-desc">{kind === 'characters' ? 'Role and appearance' : 'Description'}</label>
              <textarea id="wb-desc" rows={3} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} className="ls-input" />
            </div>
            <div className={kind === 'characters' ? '' : 'md:col-span-2'}>
              <label className="ls-label" htmlFor="wb-a">{kind === 'characters' ? 'Personality' : 'Sensory details and significance'}</label>
              <textarea id="wb-a" rows={3} value={draft.extraA} onChange={(e) => setDraft({ ...draft, extraA: e.target.value })} className="ls-input" />
            </div>
            {kind === 'characters' && (
              <div>
                <label className="ls-label" htmlFor="wb-b">Background</label>
                <textarea id="wb-b" rows={3} value={draft.extraB} onChange={(e) => setDraft({ ...draft, extraB: e.target.value })} className="ls-input" />
              </div>
            )}
            <div className="flex justify-end gap-2 md:col-span-2">
              <button type="button" onClick={() => setDraft(null)} className="ls-btn ls-btn-ghost">Cancel</button>
              <button type="submit" className="ls-btn ls-btn-primary">{draft.id ? 'Save Changes' : `Add ${singular}`}</button>
            </div>
          </form>
        )}

        {items.length === 0 ? (
          <div className="ls-card flex flex-col items-center px-6 py-16 text-center">
            <Icon className="mb-3 h-8 w-8 text-accent opacity-70" strokeWidth={1.5} />
            <p className="text-sm font-medium">{kind === 'characters' ? 'No characters yet' : 'No locations yet'}</p>
            <p className="mt-1 max-w-sm text-xs text-muted">{kind === 'characters' ? 'Record who your people are, how they think and where they came from.' : 'Record the places of your story and what makes each one feel real.'}</p>
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fill,minmax(280px,1fr))] gap-4">
            {kind === 'characters'
              ? characters.map((c) => (
                  <article key={c.id} className="ls-card group p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" className="min-w-0 text-left" onClick={() => setDraft({ id: c.id, name: c.name, description: c.description ?? '', extraA: c.personality ?? '', extraB: c.background ?? '' })}>
                        <h3 className="truncate text-[14px] font-semibold">{c.name}</h3>
                      </button>
                      <button type="button" onClick={() => setToDelete({ id: c.id, name: c.name, kind: 'characters' })} className="rounded p-1 text-faint opacity-0 hover:text-danger group-hover:opacity-100" title="Delete character" aria-label={`Delete ${c.name}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {c.description && <p className="mt-2 line-clamp-3 text-[12.5px] leading-relaxed text-muted select-text">{c.description}</p>}
                    {c.personality && <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-faint"><span className="text-muted">Personality · </span>{c.personality}</p>}
                    {c.background && <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-faint"><span className="text-muted">Background · </span>{c.background}</p>}
                  </article>
                ))
              : locations.map((l) => (
                  <article key={l.id} className="ls-card group p-4">
                    <div className="flex items-start justify-between gap-2">
                      <button type="button" className="min-w-0 text-left" onClick={() => setDraft({ id: l.id, name: l.name, description: l.description ?? '', extraA: l.details ?? '', extraB: '' })}>
                        <h3 className="truncate text-[14px] font-semibold">{l.name}</h3>
                      </button>
                      <button type="button" onClick={() => setToDelete({ id: l.id, name: l.name, kind: 'locations' })} className="rounded p-1 text-faint opacity-0 hover:text-danger group-hover:opacity-100" title="Delete location" aria-label={`Delete ${l.name}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {l.description && <p className="mt-2 line-clamp-3 text-[12.5px] leading-relaxed text-muted select-text">{l.description}</p>}
                    {l.details && <p className="mt-2 line-clamp-3 text-xs leading-relaxed text-faint">{l.details}</p>}
                  </article>
                ))}
          </div>
        )}
      </div>

      {toDelete && (
        <ConfirmDialog
          title={toDelete.kind === 'characters' ? 'Delete character?' : 'Delete location?'}
          message={`${toDelete.name} will be permanently removed.`}
          confirmLabel="Delete"
          onConfirm={remove}
          onCancel={() => setToDelete(null)}
        />
      )}
    </div>
  );
};
