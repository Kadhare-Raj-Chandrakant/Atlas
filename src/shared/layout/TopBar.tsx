import { useEffect, type ReactNode } from 'react'
import { useAppStore } from '../store/app-store'

interface TopBarProps {
  children?: ReactNode
}

export function TopBar({ children }: TopBarProps) {
  const canGoBack = useAppStore((s) => s.canGoBack)
  const canGoForward = useAppStore((s) => s.canGoForward)
  const goBack = useAppStore((s) => s.goBack)
  const goForward = useAppStore((s) => s.goForward)

  // Support hardware mouse Back/Forward side buttons without interfering with Alt+Arrow date nav.
  useEffect(() => {
    function onMouseUp(e: MouseEvent) {
      if (e.button === 3) {
        e.preventDefault()
        goBack()
      } else if (e.button === 4) {
        e.preventDefault()
        goForward()
      }
    }
    window.addEventListener('mouseup', onMouseUp)
    return () => window.removeEventListener('mouseup', onMouseUp)
  }, [goBack, goForward])

  return (
    <header className="flex h-10 shrink-0 items-center gap-2 border-b border-neutral-800 bg-neutral-950/80 px-3 backdrop-blur-sm">
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={goBack}
          disabled={!canGoBack}
          title="Back"
          aria-label="Go back"
          className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 disabled:cursor-default disabled:text-neutral-700 disabled:hover:bg-transparent"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 18l-6-6 6-6" />
          </svg>
        </button>
        <button
          type="button"
          onClick={goForward}
          disabled={!canGoForward}
          title="Forward"
          aria-label="Go forward"
          className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-800 hover:text-neutral-100 disabled:cursor-default disabled:text-neutral-700 disabled:hover:bg-transparent"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M9 18l6-6-6-6" />
          </svg>
        </button>
      </div>
      {children}
    </header>
  )
}
