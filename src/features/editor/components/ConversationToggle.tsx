import { useCoWriterStore } from '../store'
import { Icon } from '@/shared/ui'

function AtlasGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 2a4 4 0 014 4c0 2-2 4-4 6-2-2-4-4-4-6a4 4 0 014-4z" />
      <path d="M12 22v-6" />
      <path d="M8 22h8" />
    </svg>
  )
}

/**
 * Single magical floating button on the right edge of the book page:
 * - In normal writing mode: summons Atlas onto your page.
 * - In conversation mode (with notes or chat): clicking it formats everything
 *   you shared into ONE flowing, zero-loss journal story right on the page.
 * - In conversation mode (empty): quietly steps back to normal writing.
 */
export function ConversationToggle() {
  const mode = useCoWriterStore((s) => s.mode)
  const messages = useCoWriterStore((s) => s.messages)
  const journalContext = useCoWriterStore((s) => s.journalContext)
  const isRewritingJournal = useCoWriterStore((s) => s.isRewritingJournal)
  const isProcessing = useCoWriterStore((s) => s.isProcessing)
  const enterConversation = useCoWriterStore((s) => s.enterConversation)
  const exitConversation = useCoWriterStore((s) => s.exitConversation)
  const startWriting = useCoWriterStore((s) => s.startWriting)

  const active = mode === 'conversation'
  const hasContentToFormat =
    journalContext.trim().length > 0 ||
    messages.some((m) => m.role === 'user' && m.content.trim().length > 0)

  const showWriteAction = active && hasContentToFormat

  const handleClick = () => {
    if (isRewritingJournal) return
    if (!active) {
      enterConversation()
      return
    }
    if (hasContentToFormat) {
      void startWriting()
      return
    }
    exitConversation()
  }

  const label = isRewritingJournal
    ? 'Polishing your entry…'
    : showWriteAction
      ? 'Polish everything you shared into today\u2019s journal entry'
      : active
        ? 'Return to normal writing'
        : 'Talk with Atlas inside your journal'

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={isRewritingJournal || (active && isProcessing)}
      aria-label={label}
      title={label}
      aria-pressed={active}
      className={[
        'group absolute right-7 top-1/2 z-30 -translate-y-1/2',
        'flex items-center justify-center rounded-full',
        showWriteAction ? 'h-11 gap-2 px-4' : 'h-10 w-10',
        'border backdrop-blur-xl',
        'transition-[transform,opacity,background-color,border-color,box-shadow,color] duration-300 ease-out',
        'active:scale-95 disabled:cursor-wait',
        showWriteAction
          ? 'border-primary-400/50 bg-primary-600/25 text-primary-100 shadow-[0_4px_24px_rgba(99,102,241,0.28)] opacity-95 hover:bg-primary-500/35 hover:border-primary-300/70 hover:scale-[1.03]'
          : active
            ? 'border-primary-300/25 bg-primary-500/[0.07] text-primary-200/80 shadow-[0_2px_18px_rgba(99,102,241,0.16)] opacity-60 hover:opacity-90'
            : 'border-white/[0.06] bg-white/[0.03] text-neutral-500/70 shadow-[0_1px_14px_rgba(0,0,0,0.16)] opacity-35 hover:scale-105 hover:opacity-80 hover:text-primary-200/90 hover:bg-white/[0.06] hover:border-white/15',
      ].join(' ')}
    >
      {isRewritingJournal ? (
        <Icon name="sync" size={16} className="animate-spin" aria-hidden="true" />
      ) : showWriteAction ? (
        <>
          <Icon name="pen" size={14} aria-hidden="true" />
          <span className="whitespace-nowrap text-xs font-medium">Polish Entry</span>
        </>
      ) : (
        <span className="transition-transform duration-500 ease-out group-hover:scale-105">
          <AtlasGlyph size={16} />
        </span>
      )}
    </button>
  )
}
