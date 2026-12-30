import { create } from 'zustand'
import type { Editor as EditorInstance } from '@tiptap/core'
import { runAIConversation, generateJournalEntry, type AIConversationResult } from '@/features/assistant'
import { aiAvailable, useAIStore } from '@/features/ai/hooks/useAIStore'
import {
  beginWriting,
  appendChunk,
  stopWriting as stopWritingService,
  finishWriting,
  prepareInlineResponse,
  runProgrammaticEdit,
  setConversationLocked,
  setConversationEditableFrom,
} from '../services/editor-writing-service'

export interface CoWriterMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  isStreaming?: boolean
}

const WRITE_OFFER = 'I think I have enough to write today\u2019s journal. Would you like me to?'

const NO_AI_MESSAGE =
  'Writing directly into your journal needs a connected local AI model. You can add one in Settings \u2014 your journal stays fully usable in the meantime.'

const AFFIRMATIVE =
  /^(y|ya|yes|yep|yeah|yup|sure|ok|okay|please|go ahead|do it|sounds good|write it|write|let\u2019s do it|let's do it|go for it|absolutely|definitely)\b/i

const WRITE_NOW_RE =
  /^(?:please\s+)?(?:write\s+(?:it|this)(?:\s+(?:to|in|into)\s+(?:my\s+)?journal)?|save\s+(?:this|it)(?:\s+(?:to|in|into)\s+(?:my\s+)?journal)?|turn\s+(?:this|it)\s+into\s+(?:a\s+story|my\s+journal|an?\s+entry)|rewrite\s+(?:this|it)(?:\s+as\s+a\s+story)?|polish\s+(?:this|it)|finish\s+and\s+(?:write|save))[.!\s]*$/i

const FINISH_CHAT_RE =
  /^(?:bye|goodbye|good\s*night|see\s+you|that'?s\s+all(?:\s+for\s+(?:now|today))?|i'?m\s+done(?:\s+for\s+(?:now|today))?|wrap\s+(?:it\s+)?up)[.!,\s]*$/i

const FINISH_WRITE_OFFER =
  'Before you go \u2014 want me to rewrite everything you shared into a clean story in today\u2019s journal so not a single detail is missed?'

let onJournalWrittenCb: ((html: string) => void) | null = null

export function registerOnJournalWritten(cb: ((html: string) => void) | null): void {
  onJournalWrittenCb = cb
}

let idCounter = 0
function nextId(): string {
  idCounter++
  return `cw-${Date.now()}-${idCounter}`
}

function isReadyToWrite(messages: CoWriterMessage[]): boolean {
  const userMsgs = messages.filter((m) => m.role === 'user')
  const totalChars = userMsgs.reduce((n, m) => n + m.content.trim().length, 0)
  return userMsgs.length >= 6 && totalChars >= 400
}

// Release 22 — Shared Notebook: while Atlas is replying inline, the partial
// reply is accumulated here so an interruption can still capture it as a turn.
let pendingAssistantId: string | null = null
let pendingAssistant = ''

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/**
 * Render the committed conversation as labelled notebook passages. The trailing
 * empty paragraph is the user's live writing space — the single surface where
 * they write and Atlas replies, with no separate chat input.
 */
function renderTurns(messages: CoWriterMessage[], journalPreview: string): string {
  const header = journalPreview.trim()
    ? `<p class="convo-turn-label convo-you">Today\u2019s journal</p><p>${escapeHtml(journalPreview.trim()).replace(/\n/g, '<br>')}</p>`
    : ''
  const parts = messages
    .filter((m) => m.content.trim().length > 0)
    .map((m) => {
      const isUser = m.role === 'user'
      const labelCls = isUser ? 'convo-turn-label convo-you' : 'convo-turn-label convo-atlas'
      const label = isUser ? 'You' : 'Atlas'
      const body = escapeHtml(m.content).replace(/\n/g, '<br>')
      return `<p class="${labelCls}">${label}</p><p>${body}</p>`
    })
  return header + parts.join('')
}

function syncConversationToEditor(
  editor: EditorInstance,
  messages: CoWriterMessage[],
  journalPreview: string,
  draftText = '',
): void {
  const safeDraft = draftText ? escapeHtml(draftText).replace(/\n/g, '<br>') : ''
  const html = renderTurns(messages, journalPreview) + `<p class="convo-input">${safeDraft}</p>`
  setConversationLocked(true)
  runProgrammaticEdit(() => {
    editor.commands.setContent(html, false)
    editor.commands.focus('end')
  })
  setConversationEditableFrom(editor)
}

export type EditorMode = 'editor' | 'conversation'

interface CoWriterState {
  mode: EditorMode
  messages: CoWriterMessage[]
  journalContext: string
  journalPreview: string
  earlierContext: string
  isProcessing: boolean
  isWriting: boolean
  isRewritingJournal: boolean
  writeError: string | null
  awaitingConfirm: boolean
  hasWritten: boolean
  hasOfferedWrite: boolean
  editor: EditorInstance | null
  enterConversation: () => void
  exitConversation: () => void
  setJournalContext: (contextText: string, previewText: string, earlierText?: string) => void
  clearJournalContext: () => void
  clearWriteError: () => void
  setEditor: (editor: EditorInstance | null) => void
  syncConversationSurface: () => void
  respondToJournal: () => Promise<void>
  sendMessage: (text: string) => Promise<void>
  startWriting: () => Promise<void>
  stopWriting: () => void
  /** Immediately interrupt Atlas, remove its incomplete reply, and reopen the user's last sentence with the cursor at its last letter. */
  reopenLastUserTurn: () => boolean
}

let lastAssistantFinishedAt = 0

export function getLastAssistantFinishedAt(): number {
  return lastAssistantFinishedAt
}

export const useCoWriterStore = create<CoWriterState>((set, get) => {
  const appendMessage = (msg: CoWriterMessage) =>
    set((state) => ({ messages: [...state.messages, msg] }))

  const updateMessage = (id: string, update: (m: CoWriterMessage) => CoWriterMessage) =>
    set((state) => ({
      messages: state.messages.map((m) => (m.id === id ? update(m) : m)),
    }))

  const appendAssistant = (content: string) =>
    appendMessage({ id: nextId(), role: 'assistant', content })

  return {
    mode: 'editor',
    messages: [],
    journalContext: '',
    journalPreview: '',
    earlierContext: '',
    isProcessing: false,
    isWriting: false,
    isRewritingJournal: false,
    writeError: null,
    awaitingConfirm: false,
    hasWritten: false,
    hasOfferedWrite: false,
    editor: null,

    enterConversation: () => {
      setConversationLocked(true)
      set({ mode: 'conversation', writeError: null })
    },
    exitConversation: () => {
      setConversationLocked(false)
      set({ mode: 'editor' })
    },

    setJournalContext: (contextText, previewText, earlierText = '') =>
      set({ journalContext: contextText, journalPreview: previewText, earlierContext: earlierText }),

    clearJournalContext: () => set({ journalContext: '', journalPreview: '', earlierContext: '' }),
    clearWriteError: () => set({ writeError: null }),

    setEditor: (editor) => set({ editor }),

    syncConversationSurface: () => {
      const editor = get().editor
      if (editor) syncConversationToEditor(editor, get().messages, get().journalPreview)
    },

    respondToJournal: async () => {
      const journalContext = get().journalContext.trim()
      if (!journalContext || get().messages.length > 0 || get().isProcessing || get().isWriting) {
        return
      }

      const editor = get().editor
      const inline = !!editor && get().mode === 'conversation'

      if (!aiAvailable() || !useAIStore.getState().model) {
        await useAIStore.getState().refresh()
      }
      if (!aiAvailable() || !useAIStore.getState().model) {
        appendAssistant(NO_AI_MESSAGE)
        if (inline && editor) syncConversationToEditor(editor, get().messages, get().journalPreview)
        return
      }

      set({ isProcessing: true })
      const assistantId = nextId()
      appendMessage({ id: assistantId, role: 'assistant', content: '', isStreaming: true })

      if (inline && editor) {
        syncConversationToEditor(editor, get().messages, get().journalPreview)
        set({ isWriting: true })
        beginWriting(editor, () => get().stopWriting(), {
          interruptOnSelection: false,
          appendAtEnd: true,
        })
        prepareInlineResponse(editor)
        pendingAssistantId = assistantId
        pendingAssistant = ''
      }

      try {
        const result = await runAIConversation({
          history: [],
          question: 'Respond warmly and naturally to what I just wrote above.',
          journalContext,
          earlierContext: get().earlierContext || undefined,
          forceMode: 'conversation',
          onToken: (token) => {
            if (inline && editor) {
              if (pendingAssistantId !== assistantId) return
              pendingAssistant += token
              appendChunk(editor, token)
            } else {
              updateMessage(assistantId, (m) => ({ ...m, content: m.content + token }))
            }
          },
        })
        if (inline && pendingAssistantId !== assistantId) return
        if (inline && editor) {
          finishWriting()
          set({ isWriting: false })
        }
        const finalContent = result?.content ?? pendingAssistant
        updateMessage(assistantId, (m) => ({ ...m, content: finalContent, isStreaming: false }))
      } catch (err) {
        if (inline && pendingAssistantId !== assistantId) return
        console.error('Conversation Mode auto-reply error:', err)
        const detail = err instanceof Error ? err.message : String(err)
        if (inline && editor) {
          finishWriting()
          set({ isWriting: false })
        }
        updateMessage(assistantId, (m) => ({
          ...m,
          content: `Sorry, something went wrong (${detail}). Please try again.`,
          isStreaming: false,
        }))
      } finally {
        if (inline && editor && pendingAssistantId === assistantId) {
          syncConversationToEditor(editor, get().messages, get().journalPreview)
        }
        set({ isProcessing: false })
      lastAssistantFinishedAt = Date.now()
        if (pendingAssistantId === assistantId) {
          pendingAssistantId = null
          pendingAssistant = ''
        }
      }
    },

    sendMessage: async (text: string) => {
      const trimmed = text.trim()
      if (!trimmed || get().isProcessing || get().isWriting) return

      const history = get()
        .messages.filter(
          (m) => (m.role === 'user' || m.role === 'assistant') && m.content.trim().length > 0 && !m.isStreaming,
        )
        .slice(-16)
        .map((m) => ({ role: m.role, content: m.content }))

      appendMessage({ id: nextId(), role: 'user', content: trimmed })

      const editor = get().editor
      const inline = !!editor && get().mode === 'conversation'

      // Confirmation gate: if Atlas offered to write and the user confirms, write now.
      // Otherwise clear the flag and let the conversation continue naturally via the AI.
      if (get().awaitingConfirm) {
        if (AFFIRMATIVE.test(trimmed)) {
          await get().startWriting()
          return
        }
        set({ awaitingConfirm: false })
      }

      // Explicit "write it" / "save to journal" / "rewrite this" command.
      if (WRITE_NOW_RE.test(trimmed)) {
        const hasSource =
          Boolean(get().journalContext.trim()) ||
          get().messages.some((m) => m.role === 'user' && m.content.trim().length > 0)
        if (hasSource) {
          await get().startWriting()
          return
        }
      }

      // Finishing cue ("bye", "goodnight", "that's all"): gently offer to rewrite
      // every single detail from this session into today's journal before wrapping up.
      if (FINISH_CHAT_RE.test(trimmed) && !get().hasWritten) {
        const userCount = get().messages.filter((m) => m.role === 'user' && m.content.trim().length > 0).length
        const hasSource = Boolean(get().journalContext.trim()) || userCount >= 2
        if (hasSource) {
          set({ awaitingConfirm: true, hasOfferedWrite: true })
          appendAssistant(FINISH_WRITE_OFFER)
          if (inline && editor) syncConversationToEditor(editor, get().messages, get().journalPreview)
          return
        }
      }

      if (!aiAvailable() || !useAIStore.getState().model) {
        // Re-check live in case Ollama started after launch or state was reset by HMR.
        await useAIStore.getState().refresh()
      }

      if (!aiAvailable() || !useAIStore.getState().model) {
        const aiState = useAIStore.getState()
        console.warn('Conversation Mode AI unavailable:', {
          providerId: aiState.providerId,
          available: aiState.available,
          model: aiState.model,
          modelsCount: aiState.models.length,
        })
        const msg = aiState.available && !aiState.model
          ? 'Ollama is running, but no model is selected yet. Open Settings and pick a model.'
          : NO_AI_MESSAGE
        appendAssistant(msg)
        if (inline && editor) syncConversationToEditor(editor, get().messages, get().journalPreview)
        return
      }

      set({ isProcessing: true })
      const assistantId = nextId()
      appendMessage({ id: assistantId, role: 'assistant', content: '', isStreaming: true })

      if (inline) {
        // Re-render the committed turns (now including the line just sent) so the
        // page reads like a notebook, then open a fresh space for Atlas underneath.
        syncConversationToEditor(editor, get().messages, get().journalPreview)
        set({ isWriting: true })
        beginWriting(editor, () => get().stopWriting(), {
          interruptOnSelection: false,
          appendAtEnd: true,
        })
        prepareInlineResponse(editor)
        pendingAssistantId = assistantId
        pendingAssistant = ''
      }

      let result: AIConversationResult | undefined
      try {
        result = await runAIConversation({
          history,
          question: trimmed,
          journalContext: get().journalContext || undefined,
          earlierContext: get().earlierContext || undefined,
          onToken: (token) => {
            if (inline && editor) {
              if (pendingAssistantId !== assistantId) return
              pendingAssistant += token
              appendChunk(editor, token)
            } else {
              updateMessage(assistantId, (m) => ({ ...m, content: m.content + token }))
            }
          },
        })
        if (inline && pendingAssistantId !== assistantId) {
          // User interrupted mid-stream; keep the partial turn captured in stopWriting.
          return
        }
        if (inline && editor) {
          finishWriting()
          set({ isWriting: false })
        }
        const finalContent = result?.content ?? pendingAssistant
        updateMessage(assistantId, (m) => ({ ...m, content: finalContent, isStreaming: false }))
      } catch (err) {
        if (inline && pendingAssistantId !== assistantId) return
        console.error('Conversation Mode error:', err)
        const detail = err instanceof Error ? err.message : String(err)
        if (inline && editor) {
          finishWriting()
          set({ isWriting: false })
        }
        updateMessage(assistantId, (m) => ({
          ...m,
          content: `Sorry, something went wrong (${detail}). Please try again.`,
          isStreaming: false,
        }))
        if (inline && editor) {
          syncConversationToEditor(editor, get().messages, get().journalPreview)
        }
        set({ isProcessing: false })
      lastAssistantFinishedAt = Date.now()
        pendingAssistantId = null
        pendingAssistant = ''
        return
      }

      set({ isProcessing: false })
      lastAssistantFinishedAt = Date.now()

      // Offer to write once after substantial back-and-forth — never nag repeatedly.
      if (
        !get().hasWritten &&
        !get().awaitingConfirm &&
        !get().hasOfferedWrite &&
        isReadyToWrite(get().messages)
      ) {
        set({ awaitingConfirm: true, hasOfferedWrite: true })
        appendAssistant(WRITE_OFFER)
      }

      if (inline && editor) {
        // Normalize the document so the labels and spacing read cleanly.
        syncConversationToEditor(editor, get().messages, get().journalPreview)
        pendingAssistantId = null
      }
    },

    startWriting: async () => {
      const editor = get().editor
      if (!editor) {
        set({ awaitingConfirm: false, writeError: 'Open today\u2019s journal page first.' })
        return
      }

      // Snapshot ALL session material BEFORE touching the editor — never drop a detail.
      const fullHistory = get()
        .messages.filter(
          (m) =>
            (m.role === 'user' || m.role === 'assistant') &&
            m.content.trim().length > 0 &&
            !m.isStreaming &&
            m.content !== WRITE_OFFER &&
            m.content !== FINISH_WRITE_OFFER,
        )
        .map((m) => ({ role: m.role, content: m.content }))
      const rawSessionNotes = get().journalContext.trim()

      if (fullHistory.length === 0 && !rawSessionNotes) {
        set({
          awaitingConfirm: false,
          writeError: 'Share a few thoughts first, and I\u2019ll turn them into your journal story.',
        })
        return
      }

      if (!aiAvailable() || !useAIStore.getState().model) {
        await useAIStore.getState().refresh()
      }
      if (!aiAvailable() || !useAIStore.getState().model) {
        set({ awaitingConfirm: false, writeError: NO_AI_MESSAGE })
        return
      }

      // Keep the conversation visible while the model starts crafting the story.
      // Only switch to the clean main page and clear the raw draft once text arrives!
      set({
        awaitingConfirm: false,
        isWriting: true,
        isProcessing: true,
        isRewritingJournal: true,
        writeError: null,
      })

      let switchedToEditor = false
      let inserted = 0
      const openCleanEditor = () => {
        if (switchedToEditor) return
        switchedToEditor = true
        setConversationLocked(false)
        set({ mode: 'editor' })
        runProgrammaticEdit(() => {
          editor.commands.setContent('<p></p>', false)
          editor.commands.focus('end')
        })
        // Never cancel live story writing just because the user scrolls or clicks
        // on the book page — Esc or the Cancel button still stops cleanly.
        beginWriting(editor, () => get().stopWriting(), {
          interruptOnSelection: false,
          appendAtEnd: true,
        })
      }

      try {
        const full = await generateJournalEntry({
          history: fullHistory,
          journalContext: rawSessionNotes || undefined,
          onToken: (token) => {
            if (!get().isWriting) return
            if (!switchedToEditor) openCleanEditor()
            appendChunk(editor, token)
            inserted += token.length
          },
        })
        if (get().isWriting && inserted === 0 && full) {
          openCleanEditor()
          appendChunk(editor, full)
          inserted = full.length
        }
        if (get().isWriting && inserted === 0) {
          throw new Error('The AI returned an empty story. Your conversation is still safe.')
        }
      } catch (err) {
        console.error('Journal rewrite failed:', err)
        const detail = err instanceof Error ? err.message : String(err)
        if (switchedToEditor) finishWriting()
        set({
          isWriting: false,
          isProcessing: false,
          isRewritingJournal: false,
          writeError: `Could not rewrite your journal right now (${detail}). Your conversation was kept safe.`,
        })
        return
      }

      if (get().isWriting) {
        finishWriting()
        const finalHtml = editor.getHTML()
        if (onJournalWrittenCb) {
          onJournalWrittenCb(finalHtml)
        }
        set({
          isWriting: false,
          isProcessing: false,
          isRewritingJournal: false,
          writeError: null,
          hasWritten: true,
          journalContext: '',
          journalPreview: '',
        })
      } else {
        set({ isProcessing: false, isRewritingJournal: false })
      }
    },

    stopWriting: () => {
      if (!get().isWriting) return
      stopWritingService()

      const wasInline = get().mode === 'conversation'
      const pid = pendingAssistantId
      const ptext = pendingAssistant
      pendingAssistantId = null
      pendingAssistant = ''

      if (wasInline && pid) {
        // Keep whatever Atlas had streamed as the turn (or drop empty placeholder), then re-render.
        if (ptext.trim()) {
          updateMessage(pid, (m) => ({ ...m, content: ptext, isStreaming: false }))
        } else {
          set((state) => ({ messages: state.messages.filter((m) => m.id !== pid) }))
        }
        set({ isWriting: false, isProcessing: false })
        const editor = get().editor
        if (editor) setTimeout(() => syncConversationToEditor(editor, get().messages, get().journalPreview), 0)
        return
      }

      set({ isWriting: false, isProcessing: false, isRewritingJournal: false, hasWritten: true })
      appendAssistant('Stopped \u2014 you have the pen now.')
    },

    reopenLastUserTurn: () => {
      const state = get()
      if (state.mode !== 'conversation') return false

      // Halt Atlas immediately if it is currently streaming or thinking.
      if (state.isWriting) {
        stopWritingService()
      }
      pendingAssistantId = null
      pendingAssistant = ''

      const msgs = [...state.messages]
      // Drop the trailing Atlas reply (either streaming or just accidentally blurted out).
      while (msgs.length > 0 && msgs[msgs.length - 1].role === 'assistant') {
        msgs.pop()
      }
      if (msgs.length === 0 || msgs[msgs.length - 1].role !== 'user') {
        set({ isWriting: false, isProcessing: false, isRewritingJournal: false })
        return false
      }

      const lastUser = msgs.pop()!
      set({
        messages: msgs,
        isWriting: false,
        isProcessing: false,
        isRewritingJournal: false,
        awaitingConfirm: false,
      })

      const editor = state.editor
      if (editor) {
        // Place the user's half-finished sentence right back inside the live
        // editable line with the cursor parked at the exact last letter.
        syncConversationToEditor(editor, msgs, state.journalPreview, lastUser.content)
      }
      return true
    },
  }
})
