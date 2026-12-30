import { useRef, useEffect, useState, useCallback } from 'react'
import { getDatesWithEntries } from '@/core/memory/entry-service'
import { findEntriesBetweenDates } from '@/features/assistant/services/retrieval-service'
import { CalendarPopover } from './CalendarPopover'

interface DateNavigationProps {
  currentDate: string
  onSelectDate: (date: string) => void
}

function formatDateHeader(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
}

function moveDay(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const date = new Date(y, m - 1, d + delta)
  const yy = date.getFullYear()
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function DateNavigation({
  currentDate,
  onSelectDate,
}: DateNavigationProps) {
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [entryDates, setEntryDates] = useState<Set<string>>(new Set())
  const [entryPreviews, setEntryPreviews] = useState<Map<string, string>>(new Map())
  const [monthCounts, setMonthCounts] = useState<Map<number, number>>(new Map())
  const calendarRef = useRef<HTMLDivElement>(null)
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const [year, month] = currentDate.split('-').map(Number)
  const [viewPeriod, setViewPeriod] = useState({ year, month })

  const handleViewChange = useCallback((y: number, m: number) => {
    setViewPeriod((prev) => (prev.year === y && prev.month === m ? prev : { year: y, month: m }))
  }, [])

  useEffect(() => {
    setViewPeriod({ year, month })
  }, [year, month])

  const clearCloseTimer = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }

  const handleMouseEnter = () => {
    clearCloseTimer()
    setCalendarOpen(true)
  }

  const handleMouseLeave = () => {
    clearCloseTimer()
    closeTimerRef.current = setTimeout(() => {
      setCalendarOpen(false)
    }, 180)
  }

  useEffect(() => () => clearCloseTimer(), [])

  useEffect(() => {
    if (!calendarOpen) return
    getDatesWithEntries(viewPeriod.year, viewPeriod.month).then((dates) => {
      setEntryDates(new Set(dates))
    })
  }, [calendarOpen, viewPeriod.year, viewPeriod.month])

  // Fetch lightweight yearly summaries once per viewed year for month counts & day previews.
  useEffect(() => {
    if (!calendarOpen) return
    let active = true
    const y = viewPeriod.year
    findEntriesBetweenDates(`${y}-01-01`, `${y}-12-31`, 200)
      .then((entries) => {
        if (!active) return
        const counts = new Map<number, number>()
        const previews = new Map<string, string>()
        for (const e of entries) {
          const text = e.contentText.replace(/\s+/g, ' ').trim()
          if (!text) continue
          const m = Number(e.date.split('-')[1])
          if (m >= 1 && m <= 12) counts.set(m, (counts.get(m) ?? 0) + 1)
          previews.set(e.date, text.length > 90 ? `${text.slice(0, 90).trimEnd()}...` : text)
        }
        setMonthCounts(counts)
        setEntryPreviews(previews)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [calendarOpen, viewPeriod.year])

  useEffect(() => {
    if (!calendarOpen) return
    function handleOutside(e: MouseEvent) {
      if (calendarRef.current && !calendarRef.current.contains(e.target as Node)) {
        setCalendarOpen(false)
      }
    }
    // Use mousedown so switching month/day views (which unmounts the clicked button)
    // never tricks the document click handler into closing the calendar.
    document.addEventListener('mousedown', handleOutside)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
    }
  }, [calendarOpen])

  return (
    <div className="relative flex items-center justify-between">
      <button
        type="button"
        onClick={() => onSelectDate(moveDay(currentDate, -1))}
        className="rounded-md p-1 text-neutral-500 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-200"
        aria-label="Previous day"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12.5 15l-5-5 5-5" />
        </svg>
      </button>

      <div
        ref={calendarRef}
        className="relative"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <button
          type="button"
          onClick={() => setCalendarOpen((open) => !open)}
          aria-label="Open calendar"
          aria-expanded={calendarOpen}
          aria-haspopup="dialog"
          className="rounded-md px-2 py-1 text-sm font-medium tracking-wide text-neutral-400 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-200"
        >
          {formatDateHeader(currentDate)}
        </button>

        {calendarOpen && (
          <div className="absolute left-1/2 top-full z-50 -translate-x-1/2 pt-2">
            <CalendarPopover
              currentDate={currentDate}
              entryDates={entryDates}
              entryPreviews={entryPreviews}
              monthCounts={monthCounts}
              onViewChange={handleViewChange}
              onSelectDate={(date) => {
                onSelectDate(date)
                setCalendarOpen(false)
              }}
            />
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => onSelectDate(moveDay(currentDate, 1))}
        className="rounded-md p-1 text-neutral-500 transition-colors duration-150 hover:bg-neutral-800 hover:text-neutral-200"
        aria-label="Next day"
      >
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.5 15l5-5-5-5" />
        </svg>
      </button>
    </div>
  )
}
