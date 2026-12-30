import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAppStore } from '@/shared/store/app-store'
import type { EntitySummary } from '@/core/memory/entities/types'
import { getEntities } from '@/core/memory/entities/service'

const FILTER_TYPES: Array<{ key: string; label: string }> = [
  { key: 'All', label: 'All' },
  { key: 'Person', label: 'People' },
  { key: 'Project', label: 'Projects' },
  { key: 'Place', label: 'Places' },
  { key: 'Idea', label: 'Ideas' },
  { key: 'Task', label: 'Tasks' },
  { key: 'Topic', label: 'Topics' },
]

const TYPE_STYLES: Record<string, { dot: string; badge: string; label: string }> = {
  Person: {
    dot: 'bg-sky-400',
    badge: 'bg-sky-500/10 text-sky-300 border-sky-500/20',
    label: 'Person',
  },
  Project: {
    dot: 'bg-violet-400',
    badge: 'bg-violet-500/10 text-violet-300 border-violet-500/20',
    label: 'Project',
  },
  Place: {
    dot: 'bg-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20',
    label: 'Place',
  },
  Idea: {
    dot: 'bg-amber-400',
    badge: 'bg-amber-500/10 text-amber-300 border-amber-500/20',
    label: 'Idea',
  },
  Task: {
    dot: 'bg-rose-400',
    badge: 'bg-rose-500/10 text-rose-300 border-rose-500/20',
    label: 'Task',
  },
  Topic: {
    dot: 'bg-teal-400',
    badge: 'bg-teal-500/10 text-teal-300 border-teal-500/20',
    label: 'Topic',
  },
}

const DEFAULT_STYLE = {
  dot: 'bg-neutral-400',
  badge: 'bg-neutral-800 text-neutral-300 border-neutral-700',
  label: 'Entity',
}

type SortMode = 'mentions' | 'alpha'

function formatEntryCount(count: number): string {
  return count === 1 ? '1 entry' : `${count} entries`
}

export function EntityBrowser() {
  const [allEntities, setAllEntities] = useState<EntitySummary[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [activeFilter, setActiveFilter] = useState('All')
  const [sortMode, setSortMode] = useState<SortMode>('mentions')
  const navigate = useAppStore((s) => s.navigate)

  useEffect(() => {
    getEntities(searchQuery.trim() || undefined)
      .then(setAllEntities)
      .catch((err) => {
        console.error('Failed to load memory items:', err)
      })
  }, [searchQuery])

  // Hide Date entities by default — dates already have the Calendar view.
  const visibleBase = useMemo(
    () => allEntities.filter((e) => e.entityType !== 'Date'),
    [allEntities],
  )

  const counts = useMemo(() => {
    const map: Record<string, number> = { All: visibleBase.length }
    for (const e of visibleBase) {
      map[e.entityType] = (map[e.entityType] ?? 0) + 1
    }
    return map
  }, [visibleBase])

  const filtered = useMemo(() => {
    const list =
      activeFilter === 'All'
        ? visibleBase
        : visibleBase.filter((e) => e.entityType === activeFilter)
    return [...list].sort((a, b) => {
      if (sortMode === 'alpha') {
        return a.value.localeCompare(b.value)
      }
      if (b.occurrenceCount !== a.occurrenceCount) {
        return b.occurrenceCount - a.occurrenceCount
      }
      return a.value.localeCompare(b.value)
    })
  }, [visibleBase, activeFilter, sortMode])

  const handleEntityClick = useCallback(
    (entityId: string) => {
      navigate('entity-detail', { entityId })
    },
    [navigate],
  )

  return (
    <div className="mx-auto flex h-full w-full max-w-4xl flex-col px-6 py-8">
      <div className="shrink-0 space-y-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-100">
            Memory
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            People, places, projects, and ideas Atlas remembers from your writing.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <svg
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search people, places, projects, ideas..."
              className="w-full rounded-lg border border-neutral-800 bg-neutral-900/70 py-2.5 pl-10 pr-4 text-sm text-neutral-100 placeholder-neutral-600 outline-none transition-colors focus:border-primary-500/70 focus:ring-1 focus:ring-primary-500/40"
            />
          </div>

          <div
            className="flex shrink-0 items-center rounded-lg border border-neutral-800 bg-neutral-900/70 p-0.5 text-xs"
            role="group"
            aria-label="Sort memory items"
          >
            <button
              type="button"
              onClick={() => setSortMode('mentions')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                sortMode === 'mentions'
                  ? 'bg-neutral-800 text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              Most mentioned
            </button>
            <button
              type="button"
              onClick={() => setSortMode('alpha')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                sortMode === 'alpha'
                  ? 'bg-neutral-800 text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300'
              }`}
            >
              A–Z
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {FILTER_TYPES.map((f) => {
            const count = counts[f.key] ?? 0
            const isActive = activeFilter === f.key
            const dotClass = f.key === 'All' ? '' : (TYPE_STYLES[f.key]?.dot ?? DEFAULT_STYLE.dot)
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => setActiveFilter(f.key)}
                className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-primary-500/40 bg-primary-500/15 text-primary-200'
                    : 'border-neutral-800 bg-neutral-900/50 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
                }`}
              >
                {dotClass && <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />}
                <span>{f.label}</span>
                <span className={isActive ? 'text-primary-300/80' : 'text-neutral-600'}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-6 flex-1 overflow-y-auto pb-4">
        {filtered.length === 0 ? (
          <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-neutral-800/80">
            <p className="text-sm text-neutral-500">
              {searchQuery
                ? 'Nothing matches that search yet.'
                : activeFilter === 'All'
                  ? 'Nothing saved yet. Start writing and Atlas will remember it.'
                  : `No ${activeFilter.toLowerCase()} memories yet.`}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {filtered.map((entity) => {
              const style = TYPE_STYLES[entity.entityType] ?? DEFAULT_STYLE
              return (
                <button
                  key={entity.id}
                  type="button"
                  onClick={() => handleEntityClick(entity.id)}
                  className="group flex flex-col items-start gap-3 rounded-xl border border-neutral-800/80 bg-neutral-900/60 p-4 text-left transition-all hover:border-neutral-700 hover:bg-neutral-800/60"
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${style.badge}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                      {style.label}
                    </span>
                    <span className="text-xs text-neutral-500 group-hover:text-neutral-400">
                      {formatEntryCount(entity.occurrenceCount)}
                    </span>
                  </div>
                  <div className="w-full truncate text-base font-medium text-neutral-100 group-hover:text-white">
                    {entity.value}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
