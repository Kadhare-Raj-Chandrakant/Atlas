import { useState, useEffect, useCallback, type FormEvent } from 'react'
import { useAppStore } from '@/shared/store/app-store'
import type { EntityDetail as EntityDetailType } from '@/core/memory/entities/types'
import {
  getEntityDetail,
  getEntityCard,
  listEntityAliases,
  addEntityAlias,
  getRelatedEntityLinks,
  type EntityCard,
  type EntityAlias,
  type RelatedEntityLink,
} from '@/core/memory/entities/service'

interface EntityDetailProps {
  entityId: string
}

const TYPE_STYLES: Record<string, { dot: string; badge: string }> = {
  Person: { dot: 'bg-sky-400', badge: 'bg-sky-500/10 text-sky-300 border-sky-500/20' },
  Project: { dot: 'bg-violet-400', badge: 'bg-violet-500/10 text-violet-300 border-violet-500/20' },
  Place: { dot: 'bg-emerald-400', badge: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20' },
  Idea: { dot: 'bg-amber-400', badge: 'bg-amber-500/10 text-amber-300 border-amber-500/20' },
  Task: { dot: 'bg-rose-400', badge: 'bg-rose-500/10 text-rose-300 border-rose-500/20' },
  Topic: { dot: 'bg-teal-400', badge: 'bg-teal-500/10 text-teal-300 border-teal-500/20' },
}

const DEFAULT_STYLE = {
  dot: 'bg-neutral-400',
  badge: 'bg-neutral-800 text-neutral-300 border-neutral-700',
}

function formatDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const date = new Date(y, m - 1, d)
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function EntityDetail({ entityId }: EntityDetailProps) {
  const [detail, setDetail] = useState<EntityDetailType | null>(null)
  const [card, setCard] = useState<EntityCard | null>(null)
  const [aliases, setAliases] = useState<EntityAlias[]>([])
  const [related, setRelated] = useState<RelatedEntityLink[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [addingAlias, setAddingAlias] = useState(false)
  const [aliasInput, setAliasInput] = useState('')
  const [aliasError, setAliasError] = useState<string | null>(null)
  const [savingAlias, setSavingAlias] = useState(false)
  const navigate = useAppStore((s) => s.navigate)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setAddingAlias(false)
    setAliasInput('')
    setAliasError(null)

    Promise.all([
      getEntityDetail(entityId),
      getEntityCard(entityId).catch(() => null),
      listEntityAliases().catch(() => [] as EntityAlias[]),
      getRelatedEntityLinks(entityId).catch(() => [] as RelatedEntityLink[]),
    ])
      .then(([detailRes, cardRes, allAliases, relatedRes]) => {
        if (!active) return
        setDetail(detailRes)
        setCard(cardRes)
        setAliases(allAliases.filter((a) => a.entityId === entityId))
        setRelated(relatedRes)
      })
      .catch((err) => {
        if (!active) return
        console.error('EntityDetail error:', err)
        setError(`Failed to load memory profile: ${String(err)}`)
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [entityId])

  const handleEntryClick = useCallback(
    (date: string) => {
      navigate('today', { date })
    },
    [navigate],
  )

  const handleBack = useCallback(() => {
    navigate('entities')
  }, [navigate])

  const handleOpenGraph = useCallback(() => {
    navigate('global-graph')
  }, [navigate])

  const handleAddAlias = useCallback(
    async (e: FormEvent) => {
      e.preventDefault()
      const trimmed = aliasInput.trim()
      if (!trimmed || !detail) return
      setSavingAlias(true)
      setAliasError(null)
      try {
        const saved = await addEntityAlias(trimmed, detail.id)
        if (saved) {
          setAliases((prev) => {
            const next = prev.filter((a) => a.aliasNormalized !== saved.aliasNormalized)
            return [...next, saved].sort((a, b) => a.aliasNormalized.localeCompare(b.aliasNormalized))
          })
          setAliasInput('')
          setAddingAlias(false)
        } else {
          setAliasError('Could not save nickname.')
        }
      } catch (err) {
        console.error('Failed to add alias:', err)
        setAliasError('Could not save nickname.')
      } finally {
        setSavingAlias(false)
      }
    },
    [aliasInput, detail],
  )

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <p className="text-sm text-neutral-500">Loading...</p>
      </div>
    )
  }

  if (error || !detail) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6">
        <p className="text-sm text-neutral-500">{error || 'Memory not found.'}</p>
        <button
          type="button"
          onClick={handleBack}
          className="text-xs text-primary-400 hover:text-primary-300"
        >
          Back to Memory
        </button>
      </div>
    )
  }

  const style = TYPE_STYLES[detail.entityType] ?? DEFAULT_STYLE
  const mentionCount = card?.mentionCount ?? detail.entryDates.length
  const firstDate = card?.firstDate || detail.entryDates[detail.entryDates.length - 1] || ''
  const lastDate = card?.lastDate || detail.entryDates[0] || ''
  const recentSnippets = card?.recentSnippets ?? []
  const snippetDates = new Set(recentSnippets.map((s) => s.date))
  if (firstDate) snippetDates.add(firstDate)
  const earlierDates = detail.entryDates.filter((d) => !snippetDates.has(d))

  return (
    <div className="mx-auto flex h-full w-full max-w-3xl flex-col px-6 py-8">
      <div className="flex-1 space-y-6 overflow-y-auto pb-8">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleBack}
            className="inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm text-neutral-400 transition-colors hover:bg-neutral-800/60 hover:text-neutral-100"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M19 12H5m7-7l-7 7 7 7" />
            </svg>
            Back to Memory
          </button>

          <button
            type="button"
            onClick={handleOpenGraph}
            className="inline-flex items-center gap-1.5 rounded-lg border border-neutral-800 bg-neutral-900/70 px-3 py-1.5 text-xs font-medium text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-neutral-100"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="6" cy="6" r="3" />
              <circle cx="18" cy="6" r="3" />
              <circle cx="12" cy="18" r="3" />
              <path d="M8.5 7.5 11 15M15.5 7.5 13 15M9 6h6" />
            </svg>
            View in Knowledge Graph
          </button>
        </div>

        {/* Header */}
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight text-neutral-100">
              {detail.value}
            </h1>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${style.badge}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
              {detail.entityType}
            </span>
          </div>

          {/* Nicknames / Aliases */}
          <div className="flex flex-wrap items-center gap-2">
            {aliases.map((a) => (
              <span
                key={a.id}
                className="rounded-full border border-neutral-800 bg-neutral-900 px-2.5 py-0.5 text-xs text-neutral-300"
              >
                aka {a.alias}
              </span>
            ))}

            {addingAlias ? (
              <form onSubmit={handleAddAlias} className="inline-flex items-center gap-1.5">
                <input
                  type="text"
                  value={aliasInput}
                  onChange={(e) => setAliasInput(e.target.value)}
                  placeholder="Nickname..."
                  autoFocus
                  className="w-32 rounded-md border border-neutral-700 bg-neutral-900 px-2.5 py-1 text-xs text-neutral-100 placeholder-neutral-600 outline-none focus:border-primary-500"
                />
                <button
                  type="submit"
                  disabled={savingAlias || !aliasInput.trim()}
                  className="rounded-md bg-primary-500/20 px-2.5 py-1 text-xs font-medium text-primary-200 transition-colors hover:bg-primary-500/30 disabled:opacity-50"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingAlias(false)
                    setAliasInput('')
                    setAliasError(null)
                  }}
                  className="px-1.5 py-1 text-xs text-neutral-500 hover:text-neutral-300"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => setAddingAlias(true)}
                className="rounded-full border border-dashed border-neutral-700 px-2.5 py-0.5 text-xs text-neutral-400 transition-colors hover:border-neutral-500 hover:text-neutral-200"
              >
                + Add nickname
              </button>
            )}
          </div>
          {aliasError && <p className="text-xs text-rose-400">{aliasError}</p>}
        </div>

        {/* 3-stat strip */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/60 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Mentions
            </div>
            <div className="mt-1 text-xl font-semibold text-neutral-100">
              {mentionCount}
            </div>
          </div>
          <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/60 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              First mentioned
            </div>
            <div className="mt-1 text-sm font-medium text-neutral-200">
              {firstDate ? formatDate(firstDate) : '—'}
            </div>
          </div>
          <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/60 p-4">
            <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Last mentioned
            </div>
            <div className="mt-1 text-sm font-medium text-neutral-200">
              {lastDate ? formatDate(lastDate) : '—'}
            </div>
          </div>
        </div>

        {/* Where it all began */}
        {card && card.firstDate && (
          <section className="space-y-2">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Where it all began
            </h2>
            <button
              type="button"
              onClick={() => handleEntryClick(card.firstDate)}
              className="group w-full rounded-xl border border-primary-500/20 bg-primary-500/[0.05] p-4 text-left transition-colors hover:border-primary-500/40 hover:bg-primary-500/[0.08]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-primary-300">
                  {formatDate(card.firstDate)}
                </span>
                <span className="text-[11px] text-neutral-500 group-hover:text-primary-300">
                  Open entry →
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-neutral-300">
                {card.firstSnippet}
              </p>
            </button>
          </section>
        )}

        {/* Connected to */}
        {related.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              Connected to
            </h2>
            <div className="flex flex-wrap gap-2">
              {related.slice(0, 12).map((item) => {
                const itemStyle = TYPE_STYLES[item.entityType] ?? DEFAULT_STYLE
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate('entity-detail', { entityId: item.id })}
                    className="inline-flex items-center gap-2 rounded-full border border-neutral-800 bg-neutral-900/70 px-3 py-1.5 text-xs text-neutral-300 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-neutral-100"
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${itemStyle.dot}`} />
                    <span>{item.value}</span>
                    <span className="text-neutral-500">{item.entityType}</span>
                  </button>
                )
              })}
            </div>
          </section>
        )}

        {/* Recent mentions timeline */}
        {(recentSnippets.length > 0 || earlierDates.length > 0) && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
            Recent mentions
          </h2>

          <div className="space-y-2">
            {recentSnippets.map((item) => (
              <button
                key={item.date}
                type="button"
                onClick={() => handleEntryClick(item.date)}
                className="group w-full rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4 text-left transition-colors hover:border-neutral-700 hover:bg-neutral-800/60"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-neutral-300">
                    {formatDate(item.date)}
                  </span>
                  <span className="text-[11px] text-neutral-600 group-hover:text-neutral-400">
                    Open entry →
                  </span>
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-neutral-400">
                  {item.snippet}
                </p>
              </button>
            ))}

            {earlierDates.length > 0 && (
              <div className="pt-2">
                <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-neutral-600">
                  Other mentions
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {earlierDates.map((date) => (
                    <button
                      key={date}
                      type="button"
                      onClick={() => handleEntryClick(date)}
                      className="rounded-md border border-neutral-800 bg-neutral-900/40 px-2.5 py-1 text-xs text-neutral-400 transition-colors hover:border-neutral-700 hover:bg-neutral-800 hover:text-neutral-200"
                    >
                      {formatDate(date)}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
        )}
      </div>
    </div>
  )
}
