import { useState, useCallback, useEffect, useMemo } from 'react'
import { useAppStore } from '@/shared/store/app-store'
import { searchAll } from '@/features/search/services/search-service'
import {
  getRelatedEntities as fetchRelatedEntities,
  getGlobalGraph as fetchGlobalGraph,
} from '../services/graph-service'
import type { RelatedEntitiesResponse, GlobalGraphResponse } from '../types'
import { GraphCanvas } from './GraphCanvas'

const TYPE_FILTERS: Array<{ key: string; label: string; dot: string }> = [
  { key: 'Person', label: 'People', dot: '#38bdf8' },
  { key: 'Project', label: 'Projects', dot: '#a78bfa' },
  { key: 'Place', label: 'Places', dot: '#34d399' },
  { key: 'Idea', label: 'Ideas', dot: '#fbbf24' },
  { key: 'Task', label: 'Tasks', dot: '#fb7185' },
  { key: 'Topic', label: 'Topics', dot: '#2dd4bf' },
  { key: 'Date', label: 'Dates', dot: '#737373' },
]

interface MemoryExplorerProps {
  initialMode?: 'global' | 'neighborhood'
}

export function MemoryExplorer({ initialMode = 'global' }: MemoryExplorerProps = {}) {
  const [mode, setMode] = useState<'global' | 'neighborhood'>(initialMode)
  const [globalGraphData, setGlobalGraphData] = useState<GlobalGraphResponse | null>(null)
  const [graphData, setGraphData] = useState<RelatedEntitiesResponse | null>(null)
  const [query, setQuery] = useState('')
  const [suggestions, setSuggestions] = useState<Array<{ id: string; value: string; entityType: string }>>([])
  const [selectedEntity, setSelectedEntity] = useState<{ id: string; value: string } | null>(null)
  const [hiddenTypes, setHiddenTypes] = useState<Set<string>>(() => new Set(['Date']))
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const navigate = useAppStore((s) => s.navigate)

  // Always load global graph once so both global view and neighborhood quick-picks work.
  useEffect(() => {
    let isMounted = true
    async function loadGlobal() {
      setLoading(true)
      setError(null)
      try {
        const gData = await fetchGlobalGraph()
        if (isMounted) setGlobalGraphData(gData)
      } catch (err) {
        console.error('Failed to load global graph:', err)
        if (isMounted) setError(`Failed to load graph: ${String(err)}`)
      } finally {
        if (isMounted) setLoading(false)
      }
    }
    loadGlobal()
    return () => {
      isMounted = false
    }
  }, [initialMode])

  useEffect(() => {
    if (!query.trim()) {
      setSuggestions([])
      return
    }
    const timer = setTimeout(async () => {
      const results = await searchAll(query)
      setSuggestions(
        results.entities.map((e) => ({
          id: e.id,
          value: e.value,
          entityType: e.entityType,
        })),
      )
    }, 180)
    return () => clearTimeout(timer)
  }, [query])

  const handleSelectEntity = useCallback(async (entityId: string) => {
    setQuery('')
    setSuggestions([])
    setLoading(true)
    setError(null)

    try {
      const data = await fetchRelatedEntities(entityId)
      if (data && data.center) {
        setSelectedEntity({ id: data.center.id, value: data.center.value })
        setGraphData(data)
        setMode('neighborhood')
      } else {
        setError('Could not load that item.')
      }
    } catch (err) {
      console.error('MemoryExplorer error:', err)
      setError(`Failed to load relationships: ${String(err)}`)
    } finally {
      setLoading(false)
    }
  }, [])

  const handleNodeDoubleClick = useCallback(
    (entityId: string) => {
      navigate('entity-detail', { entityId })
    },
    [navigate],
  )

  const toggleType = useCallback((typeKey: string) => {
    setHiddenTypes((prev) => {
      const next = new Set(prev)
      if (next.has(typeKey)) next.delete(typeKey)
      else next.add(typeKey)
      return next
    })
  }, [])

  const filteredGlobalData = useMemo<GlobalGraphResponse | null>(() => {
    if (!globalGraphData) return null
    const nodes = globalGraphData.nodes.filter((n) => !hiddenTypes.has(n.entityType))
    const allowedIds = new Set(nodes.map((n) => n.id))
    const links = globalGraphData.links.filter(
      (l) => allowedIds.has(l.source) && allowedIds.has(l.target),
    )
    return { nodes, links }
  }, [globalGraphData, hiddenTypes])

  const filteredNeighborhood = useMemo<RelatedEntitiesResponse | null>(() => {
    if (!graphData) return null
    return {
      center: graphData.center,
      related: graphData.related.filter((r) => !hiddenTypes.has(r.entityType)),
    }
  }, [graphData, hiddenTypes])

  const quickPicks = useMemo(() => {
    if (!globalGraphData) return []
    return globalGraphData.nodes
      .filter((n) => n.entityType !== 'Date')
      .slice(0, 8)
  }, [globalGraphData])

  const dotFor = (t: string) => TYPE_FILTERS.find((f) => f.key === t)?.dot ?? '#737373'

  const presentTypes = useMemo(() => {
    const set = new Set<string>()
    globalGraphData?.nodes.forEach((n) => set.add(n.entityType))
    return TYPE_FILTERS.filter((f) => set.has(f.key))
  }, [globalGraphData])

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-neutral-950">
      {/* Top-left search + focus controls */}
      <div className="absolute left-5 top-5 z-20 flex flex-col gap-2 w-80 max-w-[calc(100vw-2.5rem)]">
        {mode === 'neighborhood' && selectedEntity && (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-neutral-800 bg-neutral-900/95 px-2.5 py-1.5 text-xs">
            <button
              type="button"
              onClick={() => {
                setMode('global')
                setSelectedEntity(null)
                setGraphData(null)
                setQuery('')
                setError(null)
              }}
              className="text-neutral-400 transition-colors hover:text-neutral-100"
            >
              ← All
            </button>
            <span className="truncate font-medium text-neutral-100">
              {selectedEntity.value}
            </span>
            <button
              type="button"
              onClick={() => navigate('entity-detail', { entityId: selectedEntity.id })}
              className="shrink-0 text-primary-400 transition-colors hover:text-primary-300"
            >
              Profile →
            </button>
          </div>
        )}

        <div className="relative">
          <svg
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-neutral-500"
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
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Find a person, place, project..."
            aria-label="Search entities for graph"
            aria-autocomplete="list"
            aria-controls="graph-suggestions"
            className="w-full rounded-lg border border-neutral-800 bg-neutral-900/95 py-2 pl-9 pr-3 text-sm text-neutral-100 placeholder-neutral-500 outline-none transition-colors focus:border-neutral-600"
          />
          {suggestions.length > 0 && (
            <div
              id="graph-suggestions"
              role="listbox"
              aria-label="Entity suggestions"
              className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-60 overflow-y-auto rounded-lg border border-neutral-800 bg-neutral-900/95 py-1"
            >
              {suggestions.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="option"
                  onClick={() => handleSelectEntity(s.id)}
                  className="flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm text-neutral-200 transition-colors hover:bg-neutral-800"
                >
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: dotFor(s.entityType) }}
                  />
                  <span className="truncate">{s.value}</span>
                  <span className="ml-auto text-xs text-neutral-500">{s.entityType}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Type legend / filter toggles */}
        {presentTypes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {presentTypes.map((t) => {
              const hidden = hiddenTypes.has(t.key)
              return (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => toggleType(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors ${
                    hidden
                      ? 'border-neutral-800/70 bg-neutral-950/60 text-neutral-600 line-through'
                      : 'border-neutral-800 bg-neutral-900/90 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: t.dot, opacity: hidden ? 0.3 : 1 }}
                  />
                  <span>{t.label}</span>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {/* Canvas area */}
      <div className="relative flex h-full w-full flex-1 overflow-hidden">
        {loading && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-neutral-950/70">
            <p className="text-sm text-neutral-400">Loading...</p>
          </div>
        )}

        {error && !loading && (
          <div className="flex h-full w-full items-center justify-center">
            <p className="text-sm text-neutral-400">{error}</p>
          </div>
        )}

        {mode === 'global' && filteredGlobalData && !loading && !error && (
          filteredGlobalData.nodes.length === 0 ? (
            <div className="flex h-full w-full flex-col items-center justify-center p-6 text-center">
              <p className="text-sm font-medium text-neutral-300">
                {globalGraphData && globalGraphData.nodes.length > 0
                  ? 'All categories are hidden.'
                  : 'Nothing mapped yet.'}
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                {globalGraphData && globalGraphData.nodes.length > 0
                  ? 'Toggle a filter above to show connections.'
                  : 'Write a few entries in Today and connections will appear here.'}
              </p>
            </div>
          ) : (
            <GraphCanvas
              key="global-canvas"
              globalData={filteredGlobalData}
              onNodeClick={handleSelectEntity}
              onNodeDoubleClick={handleNodeDoubleClick}
            />
          )
        )}

        {mode === 'neighborhood' && filteredNeighborhood && !loading && !error && (
          <GraphCanvas
            key={`nb-${filteredNeighborhood.center.id}`}
            data={filteredNeighborhood}
            onNodeClick={handleSelectEntity}
            onNodeDoubleClick={handleNodeDoubleClick}
          />
        )}

        {/* Friendly starter state when opened in neighborhood mode with nothing picked yet */}
        {mode === 'neighborhood' && !filteredNeighborhood && !loading && !error && (
          <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
            <p className="text-base font-medium text-neutral-200">Explore connections</p>
            <p className="mt-1 max-w-sm text-sm text-neutral-500">
              Search above or pick an item below to see what keeps showing up around it.
            </p>
            {quickPicks.length > 0 && (
              <div className="mt-5 flex max-w-md flex-wrap justify-center gap-2">
                {quickPicks.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectEntity(item.id)}
                    className="inline-flex items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900/70 px-3 py-1.5 text-xs text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-neutral-100"
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: dotFor(item.entityType) }}
                    />
                    <span>{item.value}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
