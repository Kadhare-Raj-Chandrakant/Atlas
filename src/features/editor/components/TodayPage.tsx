import { useState, useCallback, useEffect, useRef } from 'react'
import type { Entry } from '@/core/memory'

function htmlToReadableText(html: string): string {
  if (!html || typeof document === 'undefined') return ''
  const withBreaks = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<hr\s*\/?>/gi, '\n\n')
  const div = document.createElement('div')
  div.innerHTML = withBreaks
  return (div.textContent ?? '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}
import {
  saveEntry,
  loadEntryByDate,
} from '@/core/memory/entry-service'
import { useAutosave } from '../hooks/useAutosave'
import { Editor } from './Editor'
import { EditorFooter } from './EditorFooter'
import { DateNavigation } from './DateNavigation'
import { ConversationEmptyState } from './ConversationMode'
import { ConversationToggle } from './ConversationToggle'
import { useCoWriterStore, registerOnJournalWritten } from '../store'
import {
  getConversationEditableFrom,
  registerScrollFollowListener,
} from '../services/editor-writing-service'
import {
  useTypographyStore,
  getComputedEditorTypography,
} from '../store/typography-store'
import { cn } from '@/shared/utils/cn'
import { AISetupCard, useAIStore } from '@/features/ai'
import { Icon } from '@/shared/ui'

function createEntryForDate(dateStr: string): Entry {
  const now = new Date()
  const id = crypto.randomUUID()

  return {
    id,
    date: dateStr,
    content: '',
    metadata: {
      id,
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      wordCount: 0,
      charCount: 0,
    },
  }
}

function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function isToday(dateStr: string): boolean {
  return dateStr === getLocalDateString()
}

interface TodayPageProps {
  initialDate?: string
}

export function TodayPage({ initialDate }: TodayPageProps) {
  const todayStr = initialDate || getLocalDateString()
  const [currentDate, setCurrentDate] = useState(todayStr)
  const [entry, setEntry] = useState<Entry | null>(null)
  const [previousNotesHtml, setPreviousNotesHtml] = useState<string | null>(null)
  const [charCount, setCharCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const currentDateRef = useRef(currentDate)
  currentDateRef.current = currentDate
  const initialDayContentRef = useRef<string | null>(null)

  const mode = useCoWriterStore((s) => s.mode)
  const isWriting = useCoWriterStore((s) => s.isWriting)
  const isProcessing = useCoWriterStore((s) => s.isProcessing)
  const messages = useCoWriterStore((s) => s.messages)
  const journalPreview = useCoWriterStore((s) => s.journalPreview)
  const editor = useCoWriterStore((s) => s.editor)
  const setJournalContext = useCoWriterStore((s) => s.setJournalContext)
  const clearJournalContext = useCoWriterStore((s) => s.clearJournalContext)
  const syncConversationSurface = useCoWriterStore((s) => s.syncConversationSurface)
  const respondToJournal = useCoWriterStore((s) => s.respondToJournal)
  const sendMessage = useCoWriterStore((s) => s.sendMessage)
  const stopWriting = useCoWriterStore((s) => s.stopWriting)
  const isRewritingJournal = useCoWriterStore((s) => s.isRewritingJournal)
  const writeError = useCoWriterStore((s) => s.writeError)
  const clearWriteError = useCoWriterStore((s) => s.clearWriteError)
  const aiInitialized = useAIStore((s) => s.initialized)
  const aiReady = useAIStore((s) => s.available)
  const aiModel = useAIStore((s) => s.model)
  const prevModeRef = useRef(mode)
  const savedDraftHtmlRef = useRef('')
  const scrollRef = useRef<HTMLDivElement>(null)

  const fontId = useTypographyStore((s) => s.fontId)
  const fontSize = useTypographyStore((s) => s.fontSize)
  const lineSpacing = useTypographyStore((s) => s.lineSpacing)
  const inkTone = useTypographyStore((s) => s.inkTone)
  const organicHandwriting = useTypographyStore((s) => s.organicHandwriting)
  const linedPaper = useTypographyStore((s) => s.linedPaper)
  const pageStyle = useTypographyStore((s) => s.pageStyle)

  const typography = getComputedEditorTypography({
    fontId,
    fontSize,
    lineSpacing,
    inkTone,
    organicHandwriting,
    linedPaper,
    pageStyle,
  })

  // Keep the active writing / streaming line smoothly in view without fighting
  // the user when they intentionally scroll up to re-read earlier lines.
  const scrollToKeepVisible = useCallback((force = false) => {
    const el = scrollRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    if (force || distanceFromBottom < 220) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: force ? 'smooth' : 'auto',
      })
    }
  }, [])

  useEffect(() => {
    registerScrollFollowListener(scrollToKeepVisible)
    return () => registerScrollFollowListener(null)
  }, [scrollToKeepVisible])

  useEffect(() => {
    if (mode === 'conversation' && messages.length > 0) {
      scrollToKeepVisible(true)
    }
  }, [mode, messages.length, scrollToKeepVisible])

  const { markDirty, saveNow, isSaving, lastSaved } = useAutosave({
    onSave: useCallback(
      async (content: string) => {
        if (!entry) return
        if (!content.trim() && !initialDayContentRef.current) return
        const now = new Date().toISOString()
        const combinedContent = initialDayContentRef.current && initialDayContentRef.current.trim() !== ''
          ? `${initialDayContentRef.current}<hr class="my-6 border-neutral-800" />${content}`
          : content

        await saveEntry({
          ...entry,
          content: combinedContent,
          metadata: { ...entry.metadata, updatedAt: now, charCount: combinedContent.length },
        })
      },
      [entry],
    ),
  })

  useEffect(() => {
    registerOnJournalWritten((html) => {
      savedDraftHtmlRef.current = html
      const plainLen = htmlToReadableText(html).length
      setCharCount(plainLen)
      markDirty(html)
      void saveNow()
    })
    return () => registerOnJournalWritten(null)
  }, [markDirty, saveNow])

  useEffect(() => {
    setLoading(true)
    setError(null)
    savedDraftHtmlRef.current = ''
    clearJournalContext()
    loadEntryByDate(currentDate)
      .then((existing) => {
        if (existing && existing.content && existing.content.trim() !== '') {
          initialDayContentRef.current = existing.content
          setPreviousNotesHtml(existing.content)
          const newEntry = createEntryForDate(currentDate)
          newEntry.id = existing.id
          setEntry(newEntry)
          setCharCount(0)
        } else {
          initialDayContentRef.current = null
          setPreviousNotesHtml(null)
          setEntry(createEntryForDate(currentDate))
          setCharCount(0)
        }
      })
      .catch((err) => {
        console.error('TodayPage error:', err)
        setError(`Failed to load entry: ${String(err)}`)
        initialDayContentRef.current = null
        setPreviousNotesHtml(null)
        setEntry(createEntryForDate(currentDate))
      })
      .finally(() => setLoading(false))
  }, [currentDate, clearJournalContext])

  const navigateToDate = useCallback(
    async (newDate: string) => {
      if (newDate === currentDateRef.current) return
      // Persist the current entry, but never let a save failure trap the user on
      // the wrong day — navigation must always proceed.
      await saveNow().catch(() => {})
      setCurrentDate(newDate)
    },
    [saveNow],
  )

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault()
        const [y, m, d] = currentDateRef.current.split('-').map(Number)
        const prev = new Date(y, m - 1, d - 1)
        navigateToDate(getLocalDateString(prev))
      }
      if (e.altKey && e.key === 'ArrowRight') {
        e.preventDefault()
        const [y, m, d] = currentDateRef.current.split('-').map(Number)
        const next = new Date(y, m - 1, d + 1)
        navigateToDate(getLocalDateString(next))
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [navigateToDate])

  const handleEditorUpdate = useCallback(
    (html: string, chars: number) => {
      setCharCount(chars)
      // Follow cursor automatically when the user types near the bottom of the paper.
      const ed = useCoWriterStore.getState().editor
      const scroller = scrollRef.current
      if (ed && scroller) {
        try {
          const coords = ed.view.coordsAtPos(ed.state.selection.from)
          const rect = scroller.getBoundingClientRect()
          if (coords.bottom > rect.bottom - 96) {
            scroller.scrollTop += coords.bottom - (rect.bottom - 96)
          }
        } catch {
          // ignore transient coordinate lookup errors
        }
      }
      // In Shared Notebook mode the editor holds the live conversation, not the
      // journal entry — never let that streamed transcript autosave over the day's
      // notes. The conversation is transient; the journal entry stays intact.
      if (useCoWriterStore.getState().mode === 'conversation') return
      savedDraftHtmlRef.current = html
      markDirty(html)
    },
    [markDirty],
  )

  // Release 22 — Shared Notebook: the editor itself is the conversation surface.
  // When entering conversation mode, snapshot the live journal text so the user
  // keeps seeing what they wrote AND Atlas can read it; leaving restores the draft.
  useEffect(() => {
    if (editor && mode === 'conversation' && prevModeRef.current !== 'conversation') {
      const existingMessages = useCoWriterStore.getState().messages
      const liveHtml = editor.getHTML()
      const rawLiveText = editor.getText({ blockSeparator: '\n' }).trim()
      // Never accidentally re-wrap Conversation Mode markup ("Today's journal")
      // as a second layer of Today's journal or wipe an active chat.
      const looksLikeConvoMarkup =
        /^today[\u2019']s journal\b/i.test(rawLiveText) ||
        /\n(?:you|atlas)\n/i.test(rawLiveText)
      const liveText = looksLikeConvoMarkup
        ? ''
        : rawLiveText.replace(/\\+\s*$/, '').trim()
      const earlierText = initialDayContentRef.current
        ? htmlToReadableText(initialDayContentRef.current)
        : ''

      if (existingMessages.length === 0) {
        if (liveText) savedDraftHtmlRef.current = liveHtml
        setJournalContext(liveText, liveText, earlierText)
        syncConversationSurface()
        if (liveText) {
          void respondToJournal()
        }
      } else {
        // Returning to an existing conversation — preserve every message!
        syncConversationSurface()
      }
    }
    prevModeRef.current = mode
  }, [mode, editor, setJournalContext, syncConversationSurface, respondToJournal])

  // Commit the current paragraph as a turn when the user presses Enter (without
  // Shift) inside the editor while talking with Atlas. Shift+Enter stays a newline.
  useEffect(() => {
    if (mode !== 'conversation') return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Enter' || e.shiftKey) return
      const target = e.target as HTMLElement | null
      if (!target || !target.closest || !target.closest('.ProseMirror')) return
      if (useCoWriterStore.getState().isWriting || useCoWriterStore.getState().isProcessing) return
      const ed = useCoWriterStore.getState().editor
      if (!ed) return
      const boundary = getConversationEditableFrom()
      if (boundary !== null && ed.state.selection.$from.pos < boundary) return
      const text = ed.state.selection.$from.parent.textContent.trim()
      if (!text) return
      e.preventDefault()
      e.stopPropagation()
      void sendMessage(text)
    }
    // Capture phase so we read the current paragraph before ProseMirror splits it on Enter.
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [mode, sendMessage])

  if (loading) {
    return (
      <div className="flex h-full items-center justify-center">
        <Icon name="journal" size={24} className="animate-pulse text-neutral-700" />
      </div>
    )
  }

  if (error && !entry) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 py-8 text-center">
        <p className="text-sm text-neutral-600">{error}</p>
        <p className="text-xs text-neutral-700">Start writing a new entry for today.</p>
      </div>
    )
  }

  return (
    <div
      className={cn(
        'book-page-surface relative flex h-full w-full flex-col overflow-hidden',
        `book-page-${pageStyle}`,
        typography.isRuledPage && 'page-ruled',
      )}
      style={
        {
          '--editor-line-height-px': `${typography.lineHeightPx}px`,
        } as React.CSSProperties
      }
    >
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto scroll-smooth">
        <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-10 py-8 pr-20">
          <div className="shrink-0 space-y-3">
            <div className={cn(typography.isLightPage && 'text-[#3c3024]')}>
              <DateNavigation
                currentDate={currentDate}
                onSelectDate={navigateToDate}
              />
            </div>
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1">
                <h1
                  className={cn(
                    'text-2xl font-semibold tracking-tight',
                    typography.isLightPage ? 'text-[#241b13]' : 'text-neutral-100',
                  )}
                >
                  {isToday(currentDate) ? 'What happened today?' : 'What happened on this day?'}
                </h1>
                <p
                  className={cn(
                    'text-sm leading-relaxed',
                    typography.isLightPage ? 'text-[#6e5c49]' : 'text-neutral-600',
                  )}
                >
                  {mode === 'conversation'
                    ? 'Atlas is here with you on the page — write or talk freely.'
                    : 'Write naturally. Atlas will organize everything for you.'}
                </p>
              </div>
            </div>

            {isRewritingJournal && (
              <div
                role="status"
                className={cn(
                  'flex items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs',
                  typography.isLightPage
                    ? 'border-[#c4b191] bg-[#ece0ca] text-[#3a2d20]'
                    : 'border-primary-500/30 bg-primary-950/40 text-primary-200',
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon name="sync" size={13} className="animate-spin" aria-hidden="true" />
                  <span>Writing your story from everything you shared — keeping every detail…</span>
                </div>
                <button
                  type="button"
                  onClick={() => stopWriting()}
                  className="shrink-0 underline underline-offset-2 opacity-80 hover:opacity-100"
                >
                  Cancel
                </button>
              </div>
            )}

            {writeError && !isRewritingJournal && (
              <div
                role="alert"
                className="flex items-center justify-between gap-3 rounded-lg border border-rose-500/40 bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-200"
              >
                <span>{writeError}</span>
                <button
                  type="button"
                  onClick={() => clearWriteError()}
                  className="shrink-0 opacity-75 hover:opacity-100"
                  aria-label="Dismiss error"
                >
                  <Icon name="x" size={13} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>

          <div key={currentDate} className="relative mt-8 flex-1 pb-36">
            <Editor content={savedDraftHtmlRef.current || entry!.content} onUpdate={handleEditorUpdate} />

            {mode !== 'conversation' && previousNotesHtml && (
              <div
                className={cn(
                  'mt-10 border-t pt-6',
                  typography.isLightPage ? 'border-[#c9b99e]' : 'border-neutral-800/80',
                )}
              >
                <div
                  className={cn(
                    'mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider',
                    typography.isLightPage ? 'text-[#75624e]' : 'text-neutral-500',
                  )}
                >
                  <Icon
                    name="journal"
                    size={14}
                    className={typography.isLightPage ? 'text-[#8b5e3c]' : 'text-primary-400'}
                  />
                  <span>Earlier notes from today ({new Date(currentDate + 'T00:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })})</span>
                </div>
                <div
                  className={cn(
                    'max-w-none text-sm opacity-85 space-y-2',
                    typography.isLightPage
                      ? 'text-[#4a3c2e]'
                      : 'prose prose-invert text-neutral-400',
                  )}
                  dangerouslySetInnerHTML={{ __html: previousNotesHtml }}
                />
              </div>
            )}

            {mode === 'conversation' && aiInitialized && (!aiReady || !aiModel) && (
              <div className="mt-8 max-w-lg">
                <AISetupCard compact />
              </div>
            )}

            {mode === 'conversation' &&
              aiReady &&
              aiModel &&
              messages.length === 0 &&
              !journalPreview.trim() &&
              !isWriting &&
              !isProcessing && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <ConversationEmptyState />
                </div>
              )}
          </div>
        </div>
      </div>

      <div
        className={cn(
          'shrink-0 border-t px-10 py-3 pr-20 transition-colors',
          typography.isLightPage
            ? 'border-[#d8cab1] bg-[#ede2cc]/95 text-[#4a3c2e]'
            : 'border-neutral-900/80 bg-neutral-950/90',
        )}
      >
        <div className="mx-auto w-full max-w-6xl">
          <EditorFooter
            charCount={charCount}
            isSaving={isSaving}
            lastSaved={lastSaved}
          />
        </div>
      </div>

      <ConversationToggle />
    </div>
  )
}
