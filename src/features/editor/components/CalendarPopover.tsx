import { useState, useEffect } from 'react'

interface CalendarPopoverProps {
  currentDate: string
  entryDates: Set<string>
  entryPreviews?: Map<string, string>
  monthCounts?: Map<number, number>
  onSelectDate: (date: string) => void
  onViewChange?: (year: number, month: number) => void
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function getMonthGrid(year: number, month: number): (number | null)[][] {
  const firstDay = new Date(year, month - 1, 1).getDay()
  const daysInMonth = new Date(year, month, 0).getDate()

  const weeks: (number | null)[][] = []
  let week: (number | null)[] = []

  for (let i = 0; i < firstDay; i++) {
    week.push(null)
  }

  for (let day = 1; day <= daysInMonth; day++) {
    week.push(day)
    if (week.length === 7) {
      weeks.push(week)
      week = []
    }
  }

  if (week.length > 0) {
    while (week.length < 7) {
      week.push(null)
    }
    weeks.push(week)
  }

  return weeks
}

function pad(n: number): string {
  return n.toString().padStart(2, '0')
}

function todayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function CalendarPopover({
  currentDate,
  entryDates,
  entryPreviews,
  monthCounts,
  onSelectDate,
  onViewChange,
}: CalendarPopoverProps) {
  const [year, rawMonth] = currentDate.split('-').map(Number)
  const [viewYear, setViewYear] = useState(year)
  const [viewMonth, setViewMonth] = useState(rawMonth)
  const [showMonths, setShowMonths] = useState(false)
  const [hoveredDate, setHoveredDate] = useState<string | null>(null)

  useEffect(() => {
    onViewChange?.(viewYear, viewMonth)
  }, [viewYear, viewMonth, onViewChange])

  const grid = getMonthGrid(viewYear, viewMonth)
  const today = todayStr()

  function prevStep() {
    if (showMonths) {
      setViewYear((y) => y - 1)
      return
    }
    if (viewMonth === 1) {
      setViewYear(viewYear - 1)
      setViewMonth(12)
    } else {
      setViewMonth(viewMonth - 1)
    }
  }

  function nextStep() {
    if (showMonths) {
      setViewYear((y) => y + 1)
      return
    }
    if (viewMonth === 12) {
      setViewYear(viewYear + 1)
      setViewMonth(1)
    } else {
      setViewMonth(viewMonth + 1)
    }
  }

  function isToday(year: number, month: number, day: number): boolean {
    return today === `${year}-${pad(month)}-${pad(day)}`
  }

  function isSelected(year: number, month: number, day: number): boolean {
    return currentDate === `${year}-${pad(month)}-${pad(day)}`
  }

  function hasEntry(year: number, month: number, day: number): boolean {
    return entryDates.has(`${year}-${pad(month)}-${pad(day)}`)
  }

  const monthName = new Date(viewYear, viewMonth - 1, 1).toLocaleDateString(
    'en-US',
    { month: 'long', year: 'numeric' },
  )

  return (
    <div className="w-64 rounded-xl border border-neutral-800 bg-neutral-900 p-4 shadow-xl">
      <div className="mb-3 flex items-center justify-between">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            prevStep()
          }}
          className="rounded-md p-1 text-neutral-500 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-200"
          aria-label={showMonths ? 'Previous year' : 'Previous month'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M10 12l-4-4 4-4" />
          </svg>
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            setShowMonths((open) => !open)
          }}
          aria-label={showMonths ? 'Show calendar days' : 'Choose month'}
          className="rounded-md px-2 py-0.5 text-sm font-medium text-neutral-200 transition-colors duration-150 hover:bg-neutral-800 hover:text-white"
        >
          {showMonths ? viewYear : monthName}
        </button>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            nextStep()
          }}
          className="rounded-md p-1 text-neutral-500 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-200"
          aria-label={showMonths ? 'Next year' : 'Next month'}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <path d="M6 12l4-4-4-4" />
          </svg>
        </button>
      </div>

      {showMonths ? (
        <div className="grid grid-cols-3 gap-1.5 text-center text-xs">
          {MONTH_NAMES.map((label, idx) => {
            const m = idx + 1
            const isViewed = m === viewMonth
            const isCurrent = viewYear === year && m === rawMonth
            const count = monthCounts?.get(m) ?? 0
            return (
              <button
                key={label}
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  setViewMonth(m)
                  setShowMonths(false)
                  setHoveredDate(null)
                }}
                className={`flex flex-col items-center justify-center rounded-md py-2 text-xs font-medium transition-colors duration-150 ${
                  isViewed
                    ? 'bg-primary-500 text-white'
                    : isCurrent
                      ? 'text-primary-400 hover:bg-neutral-800'
                      : count > 0
                        ? 'text-neutral-200 hover:bg-neutral-800 hover:text-white'
                        : 'text-neutral-600 hover:bg-neutral-800/60 hover:text-neutral-300'
                }`}
              >
                <span>{label}</span>
                <span
                  className={`mt-0.5 text-[10px] tabular-nums ${
                    isViewed
                      ? 'text-white/75'
                      : count > 0
                        ? 'text-primary-400/80'
                        : 'text-transparent'
                  }`}
                >
                  {count > 0 ? `${count} ${count === 1 ? 'page' : 'pages'}` : '·'}
                </span>
              </button>
            )
          })}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-7 gap-0.5 text-center text-xs">
            {DAY_NAMES.map((name) => (
              <div key={name} className="py-1 text-[11px] font-medium uppercase tracking-wider text-neutral-600">
                {name}
              </div>
            ))}

            {grid.map((week, wi) =>
              week.map((day, di) => {
                if (day === null) {
                  return <div key={`${wi}-${di}`} />
                }

                const dateKey = `${viewYear}-${pad(viewMonth)}-${pad(day)}`
                const selected = isSelected(viewYear, viewMonth, day)
                const todayDay = isToday(viewYear, viewMonth, day)
                const hasEntryDay = hasEntry(viewYear, viewMonth, day) || Boolean(entryPreviews?.has(dateKey))

                return (
                  <button
                    key={`${wi}-${di}`}
                    type="button"
                    onClick={() => onSelectDate(dateKey)}
                    onMouseEnter={() => setHoveredDate(dateKey)}
                    onMouseLeave={() => setHoveredDate(null)}
                    aria-label={`${monthName} ${day}${hasEntryDay ? ', has entries' : ''}`}
                    aria-selected={selected}
                    className={`
                      relative flex items-center justify-center rounded-md py-1.5 text-sm
                      transition-colors duration-150
                      ${
                        selected
                          ? 'bg-primary-500 text-white'
                          : todayDay
                            ? 'text-primary-400'
                            : hasEntryDay
                              ? 'font-medium text-neutral-200 hover:bg-neutral-800 hover:text-white'
                              : 'text-neutral-500 hover:bg-neutral-800 hover:text-neutral-200'
                      }
                    `}
                  >
                    {day}
                    {hasEntryDay && (
                      <span
                        className={`absolute bottom-0.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${
                          selected ? 'bg-white/80' : 'bg-primary-400'
                        }`}
                      />
                    )}
                  </button>
                )
              }),
            )}
          </div>

          {hoveredDate && entryPreviews?.get(hoveredDate) && (
            <div className="mt-3 border-t border-neutral-800 pt-2.5 text-left">
              <div className="text-[10px] font-medium uppercase tracking-wider text-primary-400">
                {new Date(hoveredDate + 'T00:00:00').toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                  year: 'numeric',
                })}
              </div>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-neutral-400">
                {entryPreviews.get(hoveredDate)}
              </p>
            </div>
          )}
        </>
      )}
    </div>
  )
}
