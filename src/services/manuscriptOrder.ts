import type { Section } from '../types';

const bySiblingOrder = (a: Section, b: Section): number =>
  a.sort_order - b.sort_order || a.created_at.localeCompare(b.created_at);

const zone = (s: Section): number => (s.type === 'front_matter' ? 0 : s.type === 'back_matter' ? 2 : 1);

/**
 * Reading order for a manuscript: front matter, then each part or chapter
 * followed by its own children, then back matter. Stored sort_order is only
 * meaningful between siblings.
 */
export function manuscriptOrder(sections: Section[]): Section[] {
  const ids = new Set(sections.map((s) => s.id));
  const children = new Map<string, Section[]>();
  const roots: Section[] = [];
  for (const s of sections) {
    if (s.parent_id && ids.has(s.parent_id)) {
      children.set(s.parent_id, [...(children.get(s.parent_id) ?? []), s]);
    } else {
      roots.push(s);
    }
  }

  const ordered: Section[] = [];
  const visit = (s: Section): void => {
    ordered.push(s);
    (children.get(s.id) ?? []).sort(bySiblingOrder).forEach(visit);
  };
  roots.sort((a, b) => zone(a) - zone(b) || bySiblingOrder(a, b)).forEach(visit);
  return ordered;
}

/** The sections to export; choosing a part or chapter includes everything inside it. */
export function sectionsForExport(sections: Section[], selectedIds?: string[]): Section[] {
  const ordered = manuscriptOrder(sections);
  if (!selectedIds || selectedIds.length === 0) return ordered;
  const included = new Set(selectedIds);
  for (const s of ordered) {
    if (s.parent_id && included.has(s.parent_id)) included.add(s.id);
  }
  return ordered.filter((s) => included.has(s.id));
}
