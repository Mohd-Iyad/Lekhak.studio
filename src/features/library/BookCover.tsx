import React from 'react';
import { Book } from '../../types';

// Dusk palettes in the reference's violet/indigo range; chosen per book so covers stay stable.
const PALETTES: Array<[string, string, string]> = [
  ['#2a2350', '#4b3a8c', '#9a82ea'],
  ['#1d2a44', '#3b4f84', '#8fa7e8'],
  ['#3a2140', '#6c3a6e', '#d59ad4'],
  ['#1f3038', '#2f5a63', '#86c2c4'],
  ['#3b2a22', '#7a4f3a', '#e0ab86'],
  ['#232036', '#3d3760', '#b2a6ee'],
];

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return Math.abs(h);
}

/** The writer's chosen cover, or a typographic cover made from the book's own title. */
export const BookCover: React.FC<{ book: Book; className?: string }> = ({ book, className = '' }) => {
  if (book.cover_image_path?.startsWith('data:image/')) {
    return <img src={book.cover_image_path} alt={`Cover of ${book.title}`} className={`h-full w-full object-cover ${className}`} draggable={false} />;
  }
  const [deep, mid, glow] = PALETTES[hash(book.id) % PALETTES.length];
  return (
    <div
      aria-label={`${book.title} (no cover image)`}
      className={`relative flex h-full w-full flex-col items-center justify-center overflow-hidden px-6 text-center ${className}`}
      style={{ background: `radial-gradient(120% 90% at 80% 0%, ${glow}55, transparent 55%), linear-gradient(160deg, ${mid}, ${deep} 70%)` }}
    >
      <div className="absolute inset-3 rounded-[6px] border border-white/15" />
      <p className="font-book text-lg font-semibold leading-tight text-white/95 line-clamp-3">{book.title}</p>
      {book.author && <p className="mt-2 text-[10px] uppercase tracking-[0.22em] text-white/60">{book.author}</p>}
    </div>
  );
};
