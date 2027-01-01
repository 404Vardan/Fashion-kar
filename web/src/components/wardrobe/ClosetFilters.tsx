"use client";

import { Search, X } from "lucide-react";
import {
  DRESS_LEVELS,
  EMPTY_QUERY,
  facets,
  isFiltering,
  type ClosetQuery,
  type ClosetSort,
  type SearchableItem,
} from "@/lib/closetSearch";

const label = (s: string) => s.replace(/_/g, " ");

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[11px] font-semibold capitalize transition-colors ${
        on ? "bg-zinc-950 text-white" : "border border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
      }`}
    >
      {children}
    </button>
  );
}

/** Search box, filter chips and sort for the closet grid. Chips list only what this closet holds. */
export function ClosetFilters({
  items,
  query,
  onChange,
  shown,
  total,
}: {
  items: SearchableItem[];
  query: ClosetQuery;
  onChange: (q: ClosetQuery) => void;
  shown: number;
  total: number;
}) {
  const { colours, occasions } = facets(items);
  const set = (patch: Partial<ClosetQuery>) => onChange({ ...query, ...patch });
  const filtering = isFiltering(query);

  return (
    <section aria-label="Search your closet" className="space-y-2.5">
      <div className="flex gap-2">
        <label className="relative flex-1">
          <span className="sr-only">Search your closet</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" aria-hidden="true" />
          <input
            type="search"
            value={query.q}
            maxLength={80}
            onChange={(e) => set({ q: e.target.value })}
            placeholder="Search: black kurta…"
            className="min-h-[44px] w-full rounded-xl border border-zinc-200 bg-white pl-9 pr-9 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-500 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query.q && (
            <button
              type="button"
              onClick={() => set({ q: "" })}
              aria-label="Clear search"
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </label>
        <label className="shrink-0">
          <span className="sr-only">Sort</span>
          <select
            value={query.sort}
            onChange={(e) => set({ sort: e.target.value as ClosetSort })}
            className="min-h-[44px] rounded-xl border border-zinc-200 bg-white px-2.5 text-xs font-semibold text-zinc-800"
          >
            <option value="recent">Newest</option>
            <option value="colour">By colour</option>
            <option value="dressy">Dressiest</option>
          </select>
        </label>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Dress level">
        {DRESS_LEVELS.map((d) => (
          <Chip key={d.id} on={query.level === d.id} onClick={() => set({ level: query.level === d.id ? null : d.id })}>
            {d.label}
          </Chip>
        ))}
        {occasions
          .filter((o) => !DRESS_LEVELS.some((d) => d.id === o.key)) // "casual" is already a dress level
          .slice(0, 8)
          .map((o) => (
          <Chip key={o.key} on={query.occasion === o.key} onClick={() => set({ occasion: query.occasion === o.key ? null : o.key })}>
            {label(o.key)}
          </Chip>
        ))}
      </div>

      {colours.length > 1 && (
        <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Colour">
          {colours.slice(0, 12).map((c) => {
            const on = query.colours.includes(c.key);
            return (
              <Chip
                key={c.key}
                on={on}
                onClick={() => set({ colours: on ? query.colours.filter((k) => k !== c.key) : [...query.colours, c.key] })}
              >
                <span className="h-3 w-3 rounded-full border border-black/15" style={{ background: c.hex }} aria-hidden="true" />
                {c.name}
              </Chip>
            );
          })}
        </div>
      )}

      {filtering && (
        <div className="flex items-center justify-between text-xs text-zinc-600" aria-live="polite">
          <span>
            {shown} of {total} {total === 1 ? "piece" : "pieces"}
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...EMPTY_QUERY, sort: query.sort })}
            className="min-h-[36px] px-1 font-semibold text-zinc-900 underline underline-offset-2"
          >
            Clear filters
          </button>
        </div>
      )}
    </section>
  );
}
