import type { Citation } from '../types'
import { aiManager } from '../../ai/provider-manager'
import { useAIStore } from '../../ai/hooks/useAIStore'
import { routeQuery } from './query-router'
import { retrieveMemory } from './memory-retrieval'
import { addEntityAlias, formatEntityCard, getMatchingEntityCards } from './retrieval-service'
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
  const earlierBlock = input.earlierContext?.trim()
    ? `Earlier notes from today (background memory only — do not re-read or recap unless asked):\n${input.earlierContext.trim().slice(0, 2000)}`
    : ''
  const todayBlock = input.journalContext?.trim()
    ? `What the user just wrote right now:\n${input.journalContext.trim().slice(0, 3500)}`
    : ''

  if (effectiveMode === 'conversation') {
    // Real back-and-forth through the local LLM; passively inject compact Entity Cards (max 3)
    // only when known SQLite entity names appear in the user message or today's notes.
    promptMode = 'conversation'
    const parts: string[] = []
    if (earlierBlock) parts.push(earlierBlock)
    if (todayBlock) parts.push(todayBlock)
    try {
      const cardQuery = [input.question, input.journalContext ?? '', input.earlierContext ?? '']
        .filter(Boolean)
        .join('\n')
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
    // Pure knowledge: never query the journal.
    promptMode = 'knowledge'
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
