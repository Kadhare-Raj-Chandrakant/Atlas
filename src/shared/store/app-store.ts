import { create } from 'zustand'

export interface NavEntry {
  view: string
  params: Record<string, string>
}

const MAX_HISTORY = 50

function sameNav(a: NavEntry, b: NavEntry): boolean {
  if (a.view !== b.view) return false
  const aKeys = Object.keys(a.params).sort()
  const bKeys = Object.keys(b.params).sort()
  if (aKeys.length !== bKeys.length) return false
  return aKeys.every((k, i) => k === bKeys[i] && a.params[k] === b.params[k])
}

interface AppState {
  activeView: string
  params: Record<string, string>
  history: NavEntry[]
  historyIndex: number
  canGoBack: boolean
  canGoForward: boolean
  navigate: (view: string, params?: Record<string, string>) => void
  goBack: () => void
  goForward: () => void
}

const INITIAL_ENTRY: NavEntry = { view: 'today', params: {} }

export const useAppStore = create<AppState>((set, get) => ({
  activeView: INITIAL_ENTRY.view,
  params: INITIAL_ENTRY.params,
  history: [INITIAL_ENTRY],
  historyIndex: 0,
  canGoBack: false,
  canGoForward: false,

  navigate: (view, params = {}) => {
    const { history, historyIndex } = get()
    const next: NavEntry = { view, params }
    const current = history[historyIndex]
    if (current && sameNav(current, next)) return

    let trimmed = history.slice(0, historyIndex + 1)
    trimmed.push(next)
    if (trimmed.length > MAX_HISTORY) {
      trimmed = trimmed.slice(trimmed.length - MAX_HISTORY)
    }
    const nextIndex = trimmed.length - 1
    set({
      activeView: view,
      params,
      history: trimmed,
      historyIndex: nextIndex,
      canGoBack: nextIndex > 0,
      canGoForward: false,
    })
  },

  goBack: () => {
    const { history, historyIndex } = get()
    if (historyIndex <= 0) return
    const nextIndex = historyIndex - 1
    const target = history[nextIndex]
    set({
      activeView: target.view,
      params: target.params,
      historyIndex: nextIndex,
      canGoBack: nextIndex > 0,
      canGoForward: nextIndex < history.length - 1,
    })
  },

  goForward: () => {
    const { history, historyIndex } = get()
    if (historyIndex >= history.length - 1) return
    const nextIndex = historyIndex + 1
    const target = history[nextIndex]
    set({
      activeView: target.view,
      params: target.params,
      historyIndex: nextIndex,
      canGoBack: nextIndex > 0,
      canGoForward: nextIndex < history.length - 1,
    })
  },
}))
