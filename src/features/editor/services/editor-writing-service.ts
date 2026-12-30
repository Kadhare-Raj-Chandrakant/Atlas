import type { Editor as EditorInstance } from '@tiptap/core'
import type { Transaction } from '@tiptap/pm/state'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'

/**
 * Editor Writing Service — "Living Ink" (Release 21).
 *
 * Owns HOW Atlas-generated text appears inside the Tiptap editor:
 *   - beginWriting()  start a streaming session at the current cursor
 *   - appendChunk()   receive a streamed token; buffer it and reveal only
 *                     COMPLETE sentences, never individual characters
 *   - stopWriting()   user took over — stop immediately, discard the buffer
 *   - finishWriting() generation finished cleanly; flush any trailing text
 *
 * The reveal is calm: each completed sentence fades in with a very subtle blur
 * that resolves and a tiny upward movement (see the `ink-reveal` decoration +
 * keyframes in editor.css). The user always has priority: any real user
 * transaction (typing, editing, moving the cursor) or the Escape key interrupts
 * writing at once.
 */

const livingInkKey = new PluginKey('livingInk')
const convoLockKey = new PluginKey('convoLock')
const liveVoiceKey = new PluginKey('liveVoice')

let liveVoiceRange: { from: number; to: number } | null = null
let scrollFollowListener: ((force?: boolean) => void) | null = null

export function registerScrollFollowListener(
  listener: ((force?: boolean) => void) | null,
): void {
  scrollFollowListener = listener
}

export function requestScrollFollow(force = false): void {
  if (!scrollFollowListener) return
  requestAnimationFrame(() => {
    scrollFollowListener?.(force)
  })
}

export function setLiveVoiceDraft(editor: EditorInstance, text: string): void {
  const cleaned = text.trim()
  if (!cleaned) return
  runProgrammaticEdit(() => {
    const docSize = editor.state.doc.content.size
    if (liveVoiceRange) {
      const from = Math.max(1, Math.min(liveVoiceRange.from, docSize))
      const to = Math.max(from, Math.min(liveVoiceRange.to, docSize))
      const prevChar = from > 1 ? editor.state.doc.textBetween(from - 1, from, ' ') : ''
      const content = prevChar.length > 0 && !/\s/.test(prevChar) ? ` ${cleaned}` : cleaned
      const tr = editor.state.tr
        .insertText(content, from, to)
        .setMeta(liveVoiceKey, { type: 'set', from, to: from + content.length })
      editor.view.dispatch(tr)
      liveVoiceRange = { from, to: from + content.length }
      return
    }

    let insertPos = editor.state.selection.from
    if (conversationLocked) {
      const endPos = Math.max(1, editor.state.doc.content.size - 1)
      if (editableFrom !== null && insertPos < editableFrom) {
        insertPos = endPos
      } else if (editableFrom === null) {
        return
      }
    }
    const prevChar =
      insertPos > 1 ? editor.state.doc.textBetween(insertPos - 1, insertPos, ' ') : ''
    const content = prevChar.length > 0 && !/\s/.test(prevChar) ? ` ${cleaned}` : cleaned
    const tr = editor.state.tr
      .insertText(content, insertPos, insertPos)
      .setMeta(liveVoiceKey, { type: 'set', from: insertPos, to: insertPos + content.length })
    editor.view.dispatch(tr)
    liveVoiceRange = { from: insertPos, to: insertPos + content.length }
  })
  requestScrollFollow()
}

export function commitLiveVoiceDraft(
  editor: EditorInstance,
  finalText: string,
  options?: { trailingSpace?: boolean },
): void {
  const cleaned = finalText.trim()
  if (!cleaned) {
    clearLiveVoiceDraft(editor)
    return
  }
  const suffix = options?.trailingSpace ? ' ' : ''
  runProgrammaticEdit(() => {
    const docSize = editor.state.doc.content.size
    if (liveVoiceRange) {
      const from = Math.max(1, Math.min(liveVoiceRange.from, docSize))
      const to = Math.max(from, Math.min(liveVoiceRange.to, docSize))
      const prevChar = from > 1 ? editor.state.doc.textBetween(from - 1, from, ' ') : ''
      const content =
        (prevChar.length > 0 && !/\s/.test(prevChar) ? ` ${cleaned}` : cleaned) + suffix
      const tr = editor.state.tr
        .insertText(content, from, to)
        .setMeta(liveVoiceKey, { type: 'clear' })
      editor.view.dispatch(tr)
      const end = Math.min(from + content.length, editor.state.doc.content.size)
      editor.commands.setTextSelection(end)
      liveVoiceRange = null
      return
    }

    let insertPos = editor.state.selection.from
    if (conversationLocked) {
      const endPos = Math.max(1, editor.state.doc.content.size - 1)
      if (editableFrom !== null && insertPos < editableFrom) {
        insertPos = endPos
      } else if (editableFrom === null) {
        return
      }
    }
    const prevChar =
      insertPos > 1 ? editor.state.doc.textBetween(insertPos - 1, insertPos, ' ') : ''
    const content =
      (prevChar.length > 0 && !/\s/.test(prevChar) ? ` ${cleaned}` : cleaned) + suffix
    const tr = editor.state.tr
      .insertText(content, insertPos, insertPos)
      .setMeta(liveVoiceKey, { type: 'clear' })
    editor.view.dispatch(tr)
    const end = Math.min(insertPos + content.length, editor.state.doc.content.size)
    editor.commands.setTextSelection(end)
  })
  requestScrollFollow()
}

export function clearLiveVoiceDraft(editor: EditorInstance | null): void {
  if (!editor || !liveVoiceRange) {
    liveVoiceRange = null
    return
  }
  const range = liveVoiceRange
  liveVoiceRange = null
  runProgrammaticEdit(() => {
    try {
      const docSize = editor.state.doc.content.size
      const from = Math.max(1, Math.min(range.from, docSize))
      const to = Math.max(from, Math.min(range.to, docSize))
      const tr = editor.state.tr.delete(from, to).setMeta(liveVoiceKey, { type: 'clear' })
      editor.view.dispatch(tr)
    } catch {
      // editor torn down
    }
  })
}

let conversationLocked = false
let editableFrom: number | null = null

export function setConversationLocked(locked: boolean): void {
  conversationLocked = locked
  if (!locked) {
    editableFrom = null
  }
}

export function setConversationEditableFrom(editor: EditorInstance): void {
  const doc = editor.state.doc
  const lastSize = doc.lastChild?.nodeSize ?? 2
  editableFrom = Math.max(1, doc.content.size - lastSize + 1)
}

export function getConversationEditableFrom(): number | null {
  return editableFrom
}

export function runProgrammaticEdit<T>(fn: () => T): T {
  const prev = inserting
  inserting = true
  try {
    return fn()
  } finally {
    inserting = prev
  }
}

const convoLockPlugin = new Plugin({
  key: convoLockKey,
  filterTransaction(tr) {
    if (!conversationLocked || inserting || !tr.docChanged) return true
    if (tr.getMeta(livingInkKey)) return true
    // If no editable boundary is set (e.g. while Atlas is replying), block all user edits.
    if (editableFrom === null) return false
    const boundary = editableFrom
    for (const step of tr.steps) {
      const from = (step as { from?: number }).from
      if (typeof from !== 'number' || from < boundary) {
        return false
      }
    }
    return true
  },
  state: {
    init: () => null,
    apply(tr) {
      if (conversationLocked && editableFrom !== null && tr.docChanged && !inserting) {
        editableFrom = tr.mapping.map(editableFrom, -1)
      }
      return null
    },
  },
})

const livingInkPlugin = new Plugin({
  key: livingInkKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, old) {
      const meta = tr.getMeta(livingInkKey)
      if (meta && meta.type === 'add') {
        // Decorate only the most recently revealed sentence; the previous one
        // has already finished animating and no longer needs the class.
        return DecorationSet.create(tr.doc, [Decoration.inline(meta.from, meta.to, { class: 'ink-reveal' })])
      }
      if (meta && meta.type === 'clear') {
        return DecorationSet.empty
      }
      return old.map(tr.mapping, tr.doc)
    },
  },
  props: {
    decorations(state) {
      return livingInkKey.getState(state)
    },
  },
})

const liveVoicePlugin = new Plugin({
  key: liveVoiceKey,
  state: {
    init: () => DecorationSet.empty,
    apply(tr, old) {
      const meta = tr.getMeta(liveVoiceKey) as
        | { type: 'set'; from: number; to: number }
        | { type: 'clear' }
        | undefined
      if (meta?.type === 'set' && meta.to > meta.from) {
        return DecorationSet.create(tr.doc, [
          Decoration.inline(meta.from, meta.to, { class: 'voice-live' }),
        ])
      }
      if (meta?.type === 'clear') {
        return DecorationSet.empty
      }
      return old.map(tr.mapping, tr.doc)
    },
  },
  props: {
    decorations(state) {
      return liveVoiceKey.getState(state)
    },
  },
})

/** Register on the editor so revealed sentences can be decorated and committed turns stay read-only. */
export const LivingInk = Extension.create({
  name: 'livingInk',
  addProseMirrorPlugins() {
    return [livingInkPlugin, convoLockPlugin, liveVoicePlugin]
  },
})

let active = false
let inserting = false
let interruptCb: (() => void) | null = null
let keydownHandler: ((e: KeyboardEvent) => void) | null = null
/** Un-revealed streamed text awaiting a sentence boundary. */
let buffer = ''
let currentEditor: EditorInstance | null = null
let clearTimer: ReturnType<typeof setTimeout> | null = null
let interruptOnSelection = true
let appendAtEnd = false

export interface BeginWritingOptions {
  /** If false, clicking or moving the cursor will not interrupt writing (Esc or typing still will). */
  interruptOnSelection?: boolean
  /** If true, always insert at the end of the document instead of the current cursor. */
  appendAtEnd?: boolean
}

export function isWriting(): boolean {
  return active
}

export function beginWriting(
  editor: EditorInstance,
  onInterrupt: () => void,
  options?: BeginWritingOptions,
): void {
  active = true
  interruptCb = onInterrupt
  buffer = ''
  currentEditor = editor
  interruptOnSelection = options?.interruptOnSelection ?? true
  appendAtEnd = options?.appendAtEnd ?? false

  // Focus without tripping the interrupt guard (focus dispatches a selection tx).
  inserting = true
  editor.commands.focus()
  inserting = false

  keydownHandler = (e: KeyboardEvent) => {
    if (!active) return
    if (e.key === 'Escape') {
      e.preventDefault()
      triggerInterrupt()
    }
  }
  document.addEventListener('keydown', keydownHandler, true)
}

/** Insert a completed thought into the editor and mark its range for the ink reveal. */
function insertText(editor: EditorInstance, text: string): void {
  if (!text) return
  inserting = true
  let from: number
  let to: number
  const segments = text.split('\n')

  if (appendAtEnd) {
    const savedSel = editor.state.selection
    const endPos = Math.max(1, editor.state.doc.content.size - 1)
    from = endPos
    editor.commands.setTextSelection(endPos)
    segments.forEach((seg, i) => {
      if (i > 0) editor.chain().splitBlock().run()
      if (seg) editor.chain().insertContent(seg).run()
    })
    to = editor.state.selection.from
    // Restore the user's cursor if they clicked elsewhere while Atlas was replying.
    if (savedSel.from !== endPos || savedSel.to !== endPos) {
      const maxPos = editor.state.doc.content.size
      const safeFrom = Math.min(savedSel.from, maxPos)
      const safeTo = Math.min(savedSel.to, maxPos)
      editor.commands.setTextSelection({ from: safeFrom, to: safeTo })
    }
  } else {
    from = editor.state.selection.from
    segments.forEach((seg, i) => {
      if (i > 0) editor.chain().splitBlock().run()
      if (seg) editor.chain().insertContent(seg).run()
    })
    to = editor.state.selection.from
  }
  inserting = false
  requestScrollFollow()

  if (to > from) {
    try {
      editor.view.dispatch(editor.state.tr.setMeta(livingInkKey, { type: 'add', from, to }))
      if (clearTimer) clearTimeout(clearTimer)
      clearTimer = setTimeout(() => {
        if (!currentEditor) return
        try {
          currentEditor.view.dispatch(currentEditor.state.tr.setMeta(livingInkKey, { type: 'clear' }))
        } catch {
          // editor was torn down — nothing to clear
        }
      }, 850)
    } catch {
      // editor unavailable — text is still in the document
    }
  }
}

/** Reveal every complete sentence currently buffered; flush natural clauses early so replies feel instant. */
function flushSentences(editor: EditorInstance): void {
  // A sentence ends with . ! or ? followed by whitespace or the end of the buffer.
  const sentenceRe = /[.!?](\s|$)/g
  let last = -1
  let m: RegExpExecArray | null
  while ((m = sentenceRe.exec(buffer)) !== null) {
    last = m.index + m[0].length
  }
  if (last > 0) {
    insertText(editor, buffer.slice(0, last))
    buffer = buffer.slice(last)
    return
  }

  // No sentence end yet — reveal up to a newline immediately.
  const nl = buffer.lastIndexOf('\n')
  if (nl >= 0) {
    insertText(editor, buffer.slice(0, nl + 1))
    buffer = buffer.slice(nl + 1)
    return
  }

  // Flush at a clause break (or word boundary) once enough text is ready so users
  // don't stare at a blank reply while a local model finishes a long sentence.
  if (buffer.length >= 28) {
    const clauseRe = /[,;:]\s/g
    let clauseEnd = -1
    let cm: RegExpExecArray | null
    while ((cm = clauseRe.exec(buffer)) !== null) {
      clauseEnd = cm.index + cm[0].length
    }
    if (clauseEnd >= 20) {
      insertText(editor, buffer.slice(0, clauseEnd))
      buffer = buffer.slice(clauseEnd)
      return
    }
  }

  if (buffer.length >= 55) {
    const space = buffer.lastIndexOf(' ')
    if (space >= 30) {
      insertText(editor, buffer.slice(0, space + 1))
      buffer = buffer.slice(space + 1)
    }
  }
}

export function appendChunk(editor: EditorInstance, text: string): void {
  if (!active || !text) return
  buffer += text
  flushSentences(editor)
}

/**
 * Open a fresh, labelled space for Atlas's reply inside the living document
 * (Release 22 — Shared Notebook). Inserts an "Atlas" label followed by an empty
 * paragraph at the end of the page, then parks the cursor there so streamed
 * tokens land in the right place. Wrapped in the `inserting` guard so the user's
 * own writing transaction handler never mistakes this for an interruption.
 */
export function prepareInlineResponse(editor: EditorInstance): void {
  inserting = true
  // Lock all user edits while Atlas streams its reply; syncConversationToEditor unlocks the next input line.
  if (conversationLocked) editableFrom = null
  const end = editor.state.doc.content.size
  editor
    .chain()
    .insertContentAt(end, '<p class="convo-turn-label convo-atlas">Atlas</p><p></p>')
    .run()
  editor.commands.focus('end')
  inserting = false
  requestScrollFollow(true)
}

function flushRemaining(editor: EditorInstance): void {
  if (buffer.trim()) {
    insertText(editor, buffer)
  }
  buffer = ''
}

export function stopWriting(): void {
  cleanup()
}

export function finishWriting(): void {
  if (active && currentEditor) {
    flushRemaining(currentEditor)
  }
  cleanup()
}

/**
 * Wired into the editor's onTransaction. While Atlas is writing, any transaction
 * that is not one of our own programmatic inserts means the user acted — so we
 * hand control straight back to them.
 */
export function handleTransaction(tr: Transaction): void {
  if (!active || inserting) return
  if (tr.docChanged || (interruptOnSelection && tr.selectionSet)) {
    triggerInterrupt()
  }
}

function triggerInterrupt(): void {
  const cb = interruptCb
  cleanup()
  if (cb) cb()
}

function cleanup(): void {
  active = false
  inserting = false
  interruptCb = null
  buffer = ''
  interruptOnSelection = true
  appendAtEnd = false
  if (clearTimer) {
    clearTimeout(clearTimer)
    clearTimer = null
  }
  if (keydownHandler) {
    document.removeEventListener('keydown', keydownHandler, true)
    keydownHandler = null
  }
  if (currentEditor) {
    const editor = currentEditor
    currentEditor = null
    // Remove any lingering ink decoration (deferred to avoid dispatching from
    // inside the user's own transaction handler).
    setTimeout(() => {
      try {
        editor.view.dispatch(editor.state.tr.setMeta(livingInkKey, { type: 'clear' }))
      } catch {
        // editor gone
      }
    }, 0)
  }
}
