import { useState, useEffect, useCallback, useMemo } from 'react'
import { useAppStore } from '@/shared/store/app-store'
import type { MemoryInsights, EntityInsightItem } from '../types'
import { getMemoryInsights } from '../services/insights-service'

const TYPE_DOT: Record<string, string> = {
  Person: 'bg-sky-400',
  Project: 'bg-violet-400',
  Place: 'bg-emerald-400',
  Idea: 'bg-amber-400',
  Task: 'bg-rose-400',
  Topic: 'bg-teal-400',
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

function shortDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
  })
}

function plural(n: number, singular: string, pluralForm: string): string {
  return `${n} ${n === 1 ? singular : pluralForm}`
}

interface TopGroupProps {
  title: string
  dotClass: string
  items: EntityInsightItem[]
  onSelect: (id: string) => void
}

function TopGroup({ title, dotClass, items, onSelect }: TopGroupProps) {
  const top = items.slice(0, 5)
  const max = Math.max(...top.map((i) => i.count), 1)

  return (
    <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
      <div className="mb-3 flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
        <h3 className="text-xs font-medium uppercase tracking-wider text-neutral-400">
          {title}
        </h3>
      </div>

      <div className="space-y-1">
        {top.map((item) => {
          const widthPct = Math.max(8, Math.round((item.count / max) * 100))
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className="group relative flex w-full items-center justify-between overflow-hidden rounded-md px-2.5 py-2 text-left text-sm transition-colors hover:bg-neutral-800/60"
            >
              <span
                className="pointer-events-none absolute inset-y-0 left-0 bg-neutral-800/40 transition-colors group-hover:bg-neutral-700/30"
                style={{ width: `${widthPct}%` }}
                aria-hidden="true"
              />
              <span className="relative truncate text-neutral-200 group-hover:text-white">
                {item.value}
              </span>
              <span className="relative ml-3 shrink-0 text-xs tabular-nums text-neutral-500">
                {item.count}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function InsightsPage() {
  const [insights, setInsights] = useState<MemoryInsights | null>(null)
  const [loading, setLoading] = useState(true)
  const navigate = useAppStore((s) => s.navigate)

  useEffect(() => {
    getMemoryInsights()
      .then(setInsights)
      .catch((err) => {
        console.error('Failed to load insights:', err)
      })
      .finally(() => setLoading(false))
  }, [])

  const handleEntityClick = useCallback(
    (id: string) => {
      navigate('entity-detail', { entityId: id })
    },
    [navigate],
  )

  const handleEntryClick = useCallback(
    (date: string) => {
      navigate('today', { date })
    },
    [navigate],
  )

  const { weeks, activeDaysLastYear, maxCount, monthLabels } = useMemo(() => {
    if (!insights) {
      return { weeks: [] as Array<Array<{ date: string; count: number }>>, activeDaysLastYear: 0, maxCount: 1, monthLabels: [] as Array<{ weekIdx: number; label: string }> }
    }
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const activityMap = new Map(insights.dailyActivity.map((d) => [d.date, d.count]))
    const days: Array<{ date: string; count: number; month: number }> = []

    let activeDays = 0
    for (let i = 364; i >= 0; i--) {
      const d = new Date(today)
      d.setDate(d.getDate() - i)
      const dateStr = toLocalDateStr(d)
      const count = activityMap.get(dateStr) || 0
      if (count > 0) activeDays++
      days.push({ date: dateStr, count, month: d.getMonth() })
    }

    const groupedWeeks: Array<Array<{ date: string; count: number; month: number }>> = []
    for (let i = 0; i < days.length; i += 7) {
      groupedWeeks.push(days.slice(i, i + 7))
    }

    const labels: Array<{ weekIdx: number; label: string }> = []
    let lastMonth = -1
    groupedWeeks.forEach((week, wi) => {
      const first = week[0]
      if (first && first.month !== lastMonth) {
        const [y, m, day] = first.date.split('-').map(Number)
        const label = new Date(y, m - 1, day).toLocaleDateString('en-US', { month: 'short' })
        labels.push({ weekIdx: wi, label })
        lastMonth = first.month
      }
    })

    const max = Math.max(...days.map((d) => d.count), 1)
    return {
      weeks: groupedWeeks,
      activeDaysLastYear: activeDays,
      maxCount: max,
      monthLabels: labels,
    }
  }, [insights])

  function cellColor(count: number): string {
    if (count === 0) return 'bg-neutral-800/70'
    const ratio = count / maxCount
    if (ratio > 0.66) return 'bg-primary-400'
    if (ratio > 0.33) return 'bg-primary-500/65'
    return 'bg-primary-500/35'
  }

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center" role="status" aria-live="polite">
        <p className="text-sm text-neutral-500">Loading...</p>
      </div>
    )
  }

  if (!insights) {
    return (
      <div className="flex h-full items-center justify-center" role="alert">
        <p className="text-sm text-neutral-500">Could not load insights.</p>
      </div>
    )
  }

  const isEmpty = insights.totalEntries === 0

  const topGroups = [
    { key: 'people', title: 'People', dot: TYPE_DOT.Person, items: insights.topPeople },
    { key: 'projects', title: 'Projects', dot: TYPE_DOT.Project, items: insights.topProjects },
    { key: 'places', title: 'Places', dot: TYPE_DOT.Place, items: insights.topPlaces },
    { key: 'ideas', title: 'Ideas', dot: TYPE_DOT.Idea, items: insights.topIdeas },
    { key: 'topics', title: 'Topics', dot: TYPE_DOT.Topic, items: insights.topTopics },
  ].filter((g) => g.items.length > 0)

  const monthLabelMap = new Map(monthLabels.map((m) => [m.weekIdx, m.label]))

  return (
    <div className="mx-auto h-full w-full max-w-4xl overflow-y-auto px-6 py-8">
      <div className="space-y-8 pb-8">
        {/* Header */}
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutral-100">
            Memory Insights
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Patterns from your journal.
          </p>
        </div>

        {isEmpty ? (
          <div className="flex h-48 items-center justify-center rounded-xl border border-dashed border-neutral-800/80">
            <p className="text-sm text-neutral-500">
              Write a few entries and patterns will show up here.
            </p>
          </div>
        ) : (
          <>
            {/* Top summary strip */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Entries
                </div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-neutral-100">
                  {insights.totalEntries}
                </div>
                <div className="mt-1 text-xs tabular-nums text-neutral-500">
                  Avg {Math.round(insights.avgWordsPerEntry)} words
                </div>
              </div>

              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Days written
                </div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-neutral-100">
                  {insights.daysWritten}
                </div>
                <div className="mt-1 text-xs tabular-nums text-neutral-500">
                  {activeDaysLastYear} in the past year
                </div>
              </div>

              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Current streak
                </div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-neutral-100">
                  {insights.currentStreak}
                  <span className="ml-1 text-sm font-normal text-neutral-500">
                    {insights.currentStreak === 1 ? 'day' : 'days'}
                  </span>
                </div>
                <div className="mt-1 text-xs tabular-nums text-neutral-500">
                  Best: {plural(insights.longestStreak, 'day', 'days')}
                </div>
              </div>

              <div className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                <div className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
                  Connections
                </div>
                <div className="mt-1.5 text-2xl font-semibold tabular-nums text-neutral-100">
                  {insights.totalRelationships}
                </div>
                <div className="mt-1 text-xs tabular-nums text-neutral-500">
                  {plural(insights.totalEntities, 'item', 'items')} in Memory
                </div>
              </div>
            </section>

            {/* Writing activity heatmap */}
            <section className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="text-xs font-medium uppercase tracking-wider text-neutral-400">
                  Writing activity
                </h2>
                <span className="text-xs tabular-nums text-neutral-500">
                  {plural(activeDaysLastYear, 'active day', 'active days')} in the last 12 months
                </span>
              </div>

              <div className="overflow-x-auto pb-1">
                <div className="inline-flex gap-1">
                  {weeks.map((week, wi) => (
                    <div key={wi} className="flex flex-col gap-1">
                      <div className="h-3.5 text-[10px] leading-none text-neutral-600">
                        {monthLabelMap.get(wi) ?? ''}
                      </div>
                      {week.map((day) => (
                        <div
                          key={day.date}
                          className={`h-3 w-3 rounded-[3px] ${cellColor(day.count)}`}
                          title={`${formatDate(day.date)}: ${plural(day.count, 'entry', 'entries')}`}
                        />
                      ))}
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-3 flex items-center justify-end gap-1.5 text-[10px] text-neutral-600">
                <span>Less</span>
                <span className="h-2.5 w-2.5 rounded-[2px] bg-neutral-800/70" />
                <span className="h-2.5 w-2.5 rounded-[2px] bg-primary-500/35" />
                <span className="h-2.5 w-2.5 rounded-[2px] bg-primary-500/65" />
                <span className="h-2.5 w-2.5 rounded-[2px] bg-primary-400" />
                <span>More</span>
              </div>
            </section>

            {/* Most frequent entities grouped cleanly */}
            {topGroups.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-xs font-medium uppercase tracking-wider text-neutral-500">
                  Most mentioned
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {topGroups.map((group) => (
                    <TopGroup
                      key={group.key}
                      title={group.title}
                      dotClass={group.dot}
                      items={group.items}
                      onSelect={handleEntityClick}
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Frequent pairs + Recent entries */}
            {(insights.topRelationships.length > 0 || insights.recentEntries.length > 0) && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                {insights.topRelationships.length > 0 && (
                  <section className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                    <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-neutral-400">
                      Often mentioned together
                    </h2>
                    <div className="divide-y divide-neutral-800/70">
                      {insights.topRelationships.slice(0, 8).map((rel, i) => (
                        <div
                          key={`${rel.entityAId}-${rel.entityBId}-${i}`}
                          className="flex items-center gap-2 py-2.5 text-sm first:pt-1 last:pb-1"
                        >
                          <button
                            type="button"
                            onClick={() => handleEntityClick(rel.entityAId)}
                            className="inline-flex min-w-0 items-center gap-1.5 truncate text-neutral-200 transition-colors hover:text-white"
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${TYPE_DOT[rel.entityAType] ?? 'bg-neutral-500'}`}
                            />
                            <span className="truncate">{rel.entityAValue}</span>
                          </button>
                          <span className="shrink-0 text-xs text-neutral-600">+</span>
                          <button
                            type="button"
                            onClick={() => handleEntityClick(rel.entityBId)}
                            className="inline-flex min-w-0 items-center gap-1.5 truncate text-neutral-200 transition-colors hover:text-white"
                          >
                            <span
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${TYPE_DOT[rel.entityBType] ?? 'bg-neutral-500'}`}
                            />
                            <span className="truncate">{rel.entityBValue}</span>
                          </button>
                          <span className="ml-auto shrink-0 text-xs tabular-nums text-neutral-500">
                            {plural(rel.weight, 'entry', 'entries')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                {insights.recentEntries.length > 0 && (
                  <section className="rounded-xl border border-neutral-800/80 bg-neutral-900/50 p-4">
                    <h2 className="mb-3 text-xs font-medium uppercase tracking-wider text-neutral-400">
                      Recent entries
                    </h2>
                    <div className="divide-y divide-neutral-800/70">
                      {insights.recentEntries.slice(0, 6).map((entry) => (
                        <button
                          key={entry.id}
                          type="button"
                          onClick={() => handleEntryClick(entry.date)}
                          className="group flex w-full flex-col gap-0.5 py-2.5 text-left first:pt-1 last:pb-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-neutral-300 group-hover:text-white">
                              {shortDate(entry.date)}
                            </span>
                            <span className="text-[11px] text-neutral-600 group-hover:text-neutral-400">
                              Open →
                            </span>
                          </div>
                          <span className="line-clamp-1 text-xs text-neutral-500 group-hover:text-neutral-400">
                            {entry.preview || entry.title || 'Empty entry'}
                          </span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  )
}
