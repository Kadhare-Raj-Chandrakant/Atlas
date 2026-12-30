import type { Citation } from '../types'
import { aiManager } from '../../ai/provider-manager'
import { useAIStore } from '../../ai/hooks/useAIStore'
import { routeQuery } from './query-router'
import { retrieveMemory } from './memory-retrieval'
import {
  addEntityAlias,
  findEntryByDate,
  findRecentEntries,
  formatEntityCard,
  getMatchingEntityCards,
} from './retrieval-service'
import { buildChatMessages, buildPrompt, type PromptMode } from './prompt-builder'
import { getResponse, getWritingPrompts } from './responses'
import { planConversationGuide, type GuidePlan } from './conversation-guide'

export interface AIConversationInput {
  history: { role: 'user' | 'assistant'; content: string }[]
  question: string
  /** Plain text of what the user just wrote in the current session. */
  journalContext?: string
  /** Plain text of earlier saved notes from today (background memory only). */
  earlierContext?: string
  /** Optional explicit prompt mode (e.g. 'conversation' when auto-reacting to today's journal). */
  forceMode?: PromptMode
  onToken: (token: string) => void
}

export interface AIConversationResult {
  content: string
  citations: Citation[]
  plan?: GuidePlan
}

function conversationalReply(intent: ReturnType<typeof routeQuery>['intent']): string {
  if (intent === 'WritingHelp') {
    return getWritingPrompts(3)
      .map((p, i) => `${i + 1}. ${p}`)
      .join('\n\n')
  }
  return getResponse(intent)
}

function ruleBasedFollowUpSuffix(plan: GuidePlan): string {
  return plan.ruleBasedFollowUp ? `\n\n${plan.ruleBasedFollowUp}` : ''
}

const BLOCKED_ALIASES = new Set([
  'today', 'tomorrow', 'tonight', 'yesterday', 'later', 'now', 'back', 'soon',
  'again', 'please', 'maybe', 'here', 'there', 'him', 'her', 'them', 'me', 'you',
  'it', 'that', 'this', 'someone', 'anyone', 'something',
])

function cleanEntityPhrase(s: string): string {
  return s.trim().replace(/^["'\u2018\u2019\u201C\u201D]+|["'\u2018\u2019\u201C\u201D.,!?]+$/g, '').trim()
}

const PAUSE_CUE_RE =
  /\b(wait|wait\s+a\s+(?:sec|second|minute|moment|bit)|hold\s+on|hang\s+on|one\s+(?:sec|second|minute|moment)|give\s+me\s+a\s+(?:sec|second|minute|moment)|pause|stop|hold\s+up|brb|be\s+right\s+back|ruko|ek\s+(?:sec|second|minute))\b/i

const PAUSE_REPLIES = [
  'Sure, take your time.',
  'No rush — I\u2019m right here whenever you\u2019re ready.',
  'Okay, go ahead whenever you want.',
]

let pauseReplyIdx = 0

function isPauseCue(message: string): boolean {
  const trimmed = message.trim()
  const words = trimmed.split(/\s+/).filter(Boolean)
  if (words.length === 0 || words.length > 10) return false
  // Only short stop/pause phrases (never hijack long sentences that merely contain "stop" or "wait").
  return PAUSE_CUE_RE.test(trimmed) && (words.length <= 5 || /^(?:no|nope|hey|atlas|ok(?:ay)?|we'?re|you'?re|wait|stop|hold)\b/i.test(trimmed))
}

function nextPauseReply(): string {
  const reply = PAUSE_REPLIES[pauseReplyIdx % PAUSE_REPLIES.length]
  pauseReplyIdx += 1
  return reply
}

const REFERS_TO_NOTES_RE =
  /\b(today|journal|diary|notes?|entry|entries|wrote|written|writing|above|earlier|before|previous|what\s+did\s+i|this\s+morning|this\s+page|remember|conversation|see\s+it|read\s+it|read\s+my|see\s+my|check\s+it|look\s+at\s+it|what'?s\s+in|normal\s+journal|can\s+you\s+read|can\s+you\s+see|past\s+\w*\s*days?|yesterday|last\s+day|last\s+week|days?\s+(?:ago|before|back)|two\s+days|three\s+days|whole\s+conversation|main\s+journal)\b/i

function isoDaysAgo(daysAgo: number): string {
  const d = new Date()
  d.setDate(d.getDate() - daysAgo)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function formatFriendlyDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  })
}

const PULL_PAST_DAY_RE =
  /\b(?:pull|show|read|give\s+me|get|open|bring\s+up|see|what(?:'s|\s+was|\s+is|\s+did\s+i\s+write))\b.*\b(yesterday|today|two\s+days?\s+(?:ago|before)|2\s+days?\s+(?:ago|before)|three\s+days?\s+(?:ago|before)|3\s+days?\s+(?:ago|before)|day\s+before\s+yesterday|last\s+day)\b/i

function resolveRequestedDaysAgo(message: string): number | null {
  const m = message.match(PULL_PAST_DAY_RE)
  if (!m) return null
  const phrase = m[1].toLowerCase()
  if (phrase === 'today') return 0
  if (phrase === 'yesterday' || phrase === 'last day') return 1
  if (phrase.includes('day before yesterday') || phrase.includes('two') || phrase.includes('2')) return 2
  if (phrase.includes('three') || phrase.includes('3')) return 3
  return null
}

function parseAliasTeaching(message: string): { alias: string; target: string } | null {
  const trimmed = message.trim()
  if (!trimmed || trimmed.includes('?')) return null

  const patterns: Array<{ re: RegExp; aliasIdx: number; targetIdx: number }> = [
    // "Rahu is my nickname for Rahul" / "Rahu is short for Rahul"
    {
      re: /^(.{2,40}?)\s+is\s+(?:my\s+|a\s+|the\s+)?(?:nickname|short|alias)\s+for\s+(.{2,40})$/i,
      aliasIdx: 1,
      targetIdx: 2,
    },
    // "my nickname for Rahul is Rahu"
    {
      re: /^(?:my\s+|the\s+)?(?:nickname|alias)\s+for\s+(.{2,40}?)\s+is\s+(.{2,40})$/i,
      aliasIdx: 2,
      targetIdx: 1,
    },
    // "Rahu = Rahul"
    {
      re: /^([A-Za-z][A-Za-z0-9 '\-]{1,30})\s*=\s*([A-Za-z][A-Za-z0-9 '\-]{1,30})$/,
      aliasIdx: 1,
      targetIdx: 2,
    },
    // "I call Rahul Rahu" / "I also call Rahul Rahu" (never bare "call Y X")
    {
      re: /^i\s+(?:also\s+|usually\s+|sometimes\s+)?call\s+([A-Za-z][A-Za-z '\-]{1,30}?)\s+["'\u201C]?([A-Za-z][A-Za-z0-9 '\-]{1,30})["'\u201D]?$/i,
      aliasIdx: 2,
      targetIdx: 1,
    },
  ]

  for (const { re, aliasIdx, targetIdx } of patterns) {
    const m = trimmed.match(re)
    if (!m) continue
    const alias = cleanEntityPhrase(m[aliasIdx])
    const target = cleanEntityPhrase(m[targetIdx])
    const aliasLower = alias.toLowerCase()
    if (!alias || !target || aliasLower === target.toLowerCase()) continue
    if (aliasLower.length < 2 || BLOCKED_ALIASES.has(aliasLower)) continue
    return { alias, target }
  }

  return null
}

export async function runAIConversation(
  input: AIConversationInput,
): Promise<AIConversationResult> {
  // Handle immediate human turn-taking cues ("wait", "hold on", "stop", "one sec")
  // cleanly without polluting the prompt with old notes or making the user wait.
  if (isPauseCue(input.question)) {
    return {
      content: nextPauseReply(),
      citations: [],
    }
  }

  // Deterministic zero-hallucination lookup for "pull/show/read yesterday's (or N days ago's)
  // journal entry / conversation" — NEVER lets a local model invent a fake past conversation!
  const requestedDaysAgo = resolveRequestedDaysAgo(input.question)
  if (requestedDaysAgo !== null) {
    const targetDate = isoDaysAgo(requestedDaysAgo)
    const label = formatFriendlyDate(targetDate)
    const asksConversation = /\bconversation|chat|talk(?:ed)?\b/i.test(input.question)
    try {
      const entry = await findEntryByDate(targetDate)
      if (entry && entry.contentText.trim()) {
        const note = asksConversation
          ? '\n\n(I only keep saved journal entries — raw past chat transcripts aren\u2019t stored unless they were written into the journal.)'
          : ''
        return {
          content: `Here\u2019s what is saved in your journal for ${label}:\n\n${entry.contentText.trim()}${note}`,
          citations: [{ date: targetDate, preview: entry.contentText.trim().slice(0, 100) }],
        }
      }
      // Also check UTC date string if local date differed (e.g. just after midnight IST).
      const utcDate = new Date(Date.now() - requestedDaysAgo * 86400_000).toISOString().split('T')[0]
      if (utcDate !== targetDate) {
        const utcEntry = await findEntryByDate(utcDate)
        if (utcEntry && utcEntry.contentText.trim()) {
          const note = asksConversation
            ? '\n\n(I only keep saved journal entries — raw past chat transcripts aren\u2019t stored unless they were written into the journal.)'
            : ''
          return {
            content: `Here\u2019s what is saved in your journal for ${formatFriendlyDate(utcDate)}:\n\n${utcEntry.contentText.trim()}${note}`,
            citations: [{ date: utcDate, preview: utcEntry.contentText.trim().slice(0, 100) }],
          }
        }
      }
      return {
        content: asksConversation
          ? `Nothing is saved in your journal for ${label} — and I don\u2019t store raw past chat transcripts separately, only finished journal entries.`
          : `I checked your journal for ${label}, and nothing has been saved for that day yet.`,
        citations: [],
      }
    } catch {
      return {
        content: `I couldn\u2019t read your journal for ${label} right now.`,
        citations: [],
      }
    }
  }

  // Deterministic zero-token alias teaching hook — never hallucinates via LLM.
  const aliasTeaching = parseAliasTeaching(input.question)
  if (aliasTeaching) {
    try {
      const saved = await addEntityAlias(aliasTeaching.alias, aliasTeaching.target)
      if (saved) {
        return {
          content: `Got it — I\u2019ll remember that "${saved.alias}" refers to ${saved.entityValue}.`,
          citations: [],
        }
      }
      return {
        content: `I don\u2019t have "${aliasTeaching.target}" in your journal yet, so I couldn\u2019t link "${aliasTeaching.alias}". Mention them in an entry first and tell me again.`,
        citations: [],
      }
    } catch (err) {
      console.error('Failed to save entity alias:', err)
      return {
        content: `I couldn\u2019t save that nickname right now. Please try again.`,
        citations: [],
      }
    }
  }

  const route = routeQuery(input.question)
  const effectiveMode = input.forceMode ?? route.mode
  const model = useAIStore.getState().model

  // Offline / no-model fallback for pure conversation turns.
  if (effectiveMode === 'conversation' && !model) {
    const plan = await planConversationGuide({
      message: input.question,
      route,
      history: input.history,
    })
    return {
      content: conversationalReply(route.intent) + ruleBasedFollowUpSuffix(plan),
      citations: [],
      plan,
    }
  }

  let citations: Citation[] = []
  let context = ''
  let promptMode: PromptMode = 'memory'
  const isFirstAutoTurn = input.history.length === 0 && input.forceMode === 'conversation'
  const lastUserHistory = [...input.history].reverse().find((m) => m.role === 'user')?.content ?? ''
  const refersToNotes =
    REFERS_TO_NOTES_RE.test(input.question) ||
    (lastUserHistory.length > 0 && REFERS_TO_NOTES_RE.test(lastUserHistory))
  const includeSessionNotes = isFirstAutoTurn || refersToNotes

  const earlierHeader = isFirstAutoTurn
    ? 'Earlier notes from today (background memory only — do not dump or recite unless asked):'
    : 'Saved notes in today\u2019s journal (you CAN see and read these directly — quote or summarize from them honestly when asked):'

  const earlierBlock =
    includeSessionNotes && input.earlierContext?.trim()
      ? `${earlierHeader}\n${input.earlierContext.trim().slice(0, 2500)}`
      : ''
  const todayBlock =
    includeSessionNotes && input.journalContext?.trim()
      ? `What the user wrote in this session (you CAN see and read this directly):\n${input.journalContext.trim().slice(0, 2500)}`
      : ''

  if (effectiveMode === 'conversation') {
    // Real back-and-forth through the local LLM; only match Entity Cards against
    // what the user JUST said (plus journal text on the very first auto-reply turn)
    // so unrelated people/notes never pollute ordinary conversation turns.
    promptMode = 'conversation'
    const parts: string[] = []
    if (earlierBlock) parts.push(earlierBlock)
    if (todayBlock) parts.push(todayBlock)
    if (refersToNotes) {
      // Pull real saved entries from SQLite across the past 10 days so Atlas can
      // actually read today, yesterday, two days before, etc. — never bluffing.
      try {
        const recent = await findRecentEntries(10, 8)
        const nonEmpty = recent.filter((e) => e.contentText.trim().length > 0)
        if (nonEmpty.length > 0) {
          const formatted = nonEmpty
            .map((e) => `[${e.date}]\n${e.contentText.trim()}`)
            .join('\n\n')
          parts.push(
            `Real saved entries from the user\u2019s main journal (newest first \u2014 you CAN read these directly and answer accurately by date):\n${formatted}`,
          )
          citations = nonEmpty.slice(0, 4).map((e) => ({
            date: e.date,
            preview: e.contentText.trim().slice(0, 100),
          }))
        } else if (!earlierBlock && !todayBlock) {
          parts.push('Journal status: No saved entries were found in the user\u2019s main journal for the past 10 days.')
        }
      } catch {
        if (!earlierBlock && !todayBlock) {
          parts.push('Journal status: Nothing has been written in today\u2019s journal yet.')
        }
      }
    }
    try {
      const cardQuery = isFirstAutoTurn
        ? [input.question, input.journalContext ?? ''].filter(Boolean).join('\n')
        : input.question
      const cards = await getMatchingEntityCards(cardQuery, 3)
      if (cards.length > 0) {
        parts.push(cards.map(formatEntityCard).join('\n\n'))
        citations = cards.map((c) => ({ date: c.lastDate, preview: c.firstSnippet.slice(0, 100) }))
      }
    } catch {
      // Non-fatal: keep conversation working even if DB lookup fails.
    }
    context = parts.join('\n\n')
  } else if (effectiveMode === 'knowledge') {
    // Still check Entity Cards in case the user asked "who is Kabir?" or "tell me about Atlas".
    try {
      const cards = await getMatchingEntityCards(input.question, 2)
      if (cards.length > 0) {
        promptMode = 'hybrid'
        context = cards.map(formatEntityCard).join('\n\n')
        citations = cards.map((c) => ({ date: c.lastDate, preview: c.firstSnippet.slice(0, 100) }))
      } else {
        promptMode = 'knowledge'
      }
    } catch {
      promptMode = 'knowledge'
    }
  } else {
    // Memory or hybrid: reuse the existing retrieval layer.
    promptMode = effectiveMode === 'hybrid' ? 'hybrid' : 'memory'
    const memory = await retrieveMemory({
      intent: route.intent,
      reflectionKeyword: route.reflectionKeyword,
      queryType: route.queryType,
      rawQuery: input.question,
    })
    citations = memory.citations
    context = [earlierBlock, todayBlock, memory.context].filter(Boolean).join('\n\n')
  }

  const plan =
    promptMode === 'conversation'
      ? undefined
      : await planConversationGuide({
          message: input.question,
          route,
          history: input.history,
        })

  const promptInput = {
    mode: promptMode,
    history: input.history,
    context,
    question: input.question,
    currentDate: new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
    guide:
      plan && (plan.followUpHint || plan.transitionToWriting)
        ? {
            followUpHint: plan.followUpHint,
            transitionToWriting: plan.transitionToWriting,
            facts: plan.facts,
          }
        : undefined,
  }

  if (!model) {
    throw new Error('No AI model selected')
  }

  const provider = aiManager.getProvider()

  // Prefer structured /api/chat roles for much stronger instruction following & natural tone.
  if (provider.streamChat || provider.chat) {
    const chatMessages = buildChatMessages(promptInput)
    if (provider.streamChat) {
      try {
        const streamed = await provider.streamChat(chatMessages, model, input.onToken)
        if (streamed) return { content: streamed, citations, plan }
      } catch {
        // fall through to non-streaming chat / generate
      }
    }
    if (provider.chat) {
      try {
        const chatted = await provider.chat(chatMessages, model)
        if (chatted) return { content: chatted, citations, plan }
      } catch {
        // fall through to generate
      }
    }
  }

  const prompt = buildPrompt(promptInput)

  try {
    const streamed = await provider.streamGenerate(prompt, model, input.onToken)
    if (streamed) return { content: streamed, citations, plan }
  } catch {
    // streaming failed — fall through to non-streaming generate
  }

  const generated = await provider.generate(prompt, model)
  if (generated) return { content: generated, citations, plan }

  throw new Error('AI provider returned an empty response')
}
