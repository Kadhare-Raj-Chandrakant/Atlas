import type { ChatMessage } from '@/features/ai/types'

export type PromptMode = 'memory' | 'knowledge' | 'hybrid' | 'conversation'

export interface PromptInput {
  history: { role: 'user' | 'assistant'; content: string }[]
  context: string
  question: string
  currentDate: string
  mode?: PromptMode
  /** Optional Conversation Guide plan (Milestone 18) — adds a grounded follow-up instruction. */
  guide?: {
    followUpHint: string
    transitionToWriting: boolean
    facts: string
  }
}

const BASE_IDENTITY = [
  'You are Atlas — the user\u2019s local-first personal journal and memory companion running privately on their own device.',
  'YES, you CAN see and remember what the user writes in their journal (today\u2019s notes, past entries retrieved from their local database, and Entity Cards about people, places, projects, and nicknames). Everything stays 100% private on their device.',
  'Never falsely claim you cannot see their journal. If no notes are provided or written yet for what they ask about, say so plainly (for example: "I can read your journal, though you haven\u2019t written anything for today yet.").',
  'Talk like a real, sharp, caring friend who listens closely. Read the user\u2019s exact words carefully and respond directly to what they JUST said.',
  'Use plain, everyday language. Never talk like a poet, philosopher, therapist, or scripted chatbot.',
  'Stay strictly focused on the current message. Do NOT bring up old memories, journal notes, or Entity Cards unless the user\u2019s message directly relates to them.',
  'If the user gives a short cue ("wait", "hold on", "stop", "one sec"), corrects you ("no", "not that", "I didn\u2019t mean that"), or changes topic, acknowledge it immediately and follow their lead.',
  'Track what pronouns ("he", "she", "it", "that", "them") refer to from the most recent turn.',
  'Never invent scenery, weather, memories, journal entries, or details the user did not mention.',
  'Treat attached Entity Cards and journal snippets as ground truth for dates, counts, and history. Do not invent memories outside what is provided.',
  'Never repeat the user\u2019s sentence back to them or repeat your own earlier replies.',
  'Never output markdown transcript dumps like "**User:** ... **Atlas:** ..." or roleplay the user\u2019s messages. Speak naturally in plain sentences.',
  'If the user says bye, goodbye, or goodnight, reply with a short warm goodbye.',
  'Keep replies natural and concise (usually 1 to 3 sentences unless the user asks for more).',
  'Ask a simple, genuine follow-up question only when it naturally fits — otherwise just respond.',
]

const MEMORY_IDENTITY = [
  ...BASE_IDENTITY,
  'Use ONLY the provided memory context to answer questions about the user\u2019s past.',
  'If the context contains no relevant entries, explain plainly that nothing matching was found (for example: "I couldn\u2019t find anything in your journal about that."). Never say "I am an AI model" or "I cannot answer that."',
].join('\n')

const KNOWLEDGE_IDENTITY = [
  ...BASE_IDENTITY,
  'This is a general-knowledge question, not a question about the user\u2019s journal.',
  'Answer it clearly using your own general knowledge. Do NOT reference the user\u2019s journal or claim to have found any memories \u2014 none were retrieved for this question.',
  'If you are unsure, say so honestly rather than guessing.',
].join('\n')

const HYBRID_IDENTITY = [
  ...BASE_IDENTITY,
  'This question combines general knowledge with the user\u2019s own journal.',
  'Answer in two clearly separated parts: first a short general explanation from your own knowledge, then what the user\u2019s journal actually says.',
  'Use ONLY the provided memory context for the journal part. Never invent, assume, or fabricate journal memories.',
  'If no relevant memories were provided, say so plainly in the journal part while still giving the general explanation.',
  'Make it obvious which part is general knowledge and which comes from the user\u2019s journal.',
].join('\n')

const CONVERSATION_IDENTITY = [
  ...BASE_IDENTITY,
  'This is a normal back-and-forth conversation — make the user feel seen, heard, and understood.',
  'Do not push the user to write a journal entry unless they bring it up.',
  'Do not repeat greetings if you are already mid-conversation.',
  'If the user shares something personal or heavy, show real warmth and curiosity without sounding scripted or clinical.',
].join('\n')

function identityFor(mode: PromptMode): string {
  switch (mode) {
    case 'conversation':
      return CONVERSATION_IDENTITY
    case 'knowledge':
      return KNOWLEDGE_IDENTITY
    case 'hybrid':
      return HYBRID_IDENTITY
    case 'memory':
    default:
      return MEMORY_IDENTITY
  }
}

function renderHistory(history: PromptInput['history']): string {
  if (history.length === 0) return ''
  return history
    .map((m) => `${m.role === 'user' ? 'User' : 'Atlas'}: ${m.content}`)
    .join('\n')
}

export interface JournalPromptInput {
  history: { role: 'user' | 'assistant'; content: string }[]
  journalContext?: string
  currentDate: string
}

const JOURNAL_IDENTITY = [
  'You are a strict copy-editor polishing the user\u2019s rough journal notes into clean, natural, grammatically correct first-person ("I") prose.',
  'STRICT ZERO-FICTION RULES:',
  '- Use ONLY facts, events, names, places, times, and feelings that literally appear in SOURCE NOTES below.',
  '- NEVER invent ANY character, friend, name, place, weather, scene, quote, memory, lesson, reflection, or filler sentence that is not in SOURCE NOTES.',
  '- DO NOT expand short notes into a longer essay or story. Match the exact amount of information provided: 2 sentences in -> ~2 clean sentences out; 20 details in -> ALL 20 details out.',
  '- Preserve EVERY SINGLE detail from SOURCE NOTES without dropping, skipping, or shortening any name, nickname, number, time, place, event, or feeling.',
  '- Fix grammar, spelling, punctuation, voice-to-text errors, and sentence flow. Remove filler words ("um", "uh", accidental repeats).',
  '- Write smooth, connected paragraphs — NEVER use speaker labels ("User:", "Atlas:"), bullet lists, titles, intros, or commentary.',
].join('\n')

const SHORT_ANSWER_RE = /^(?:yes|yeah|yep|yup|no|nope|not really|sure|okay|ok|exactly|right|true|false|maybe|kind of|sort of)[.!,\s]*$/i

export function extractJournalSourceText(input: Pick<JournalPromptInput, 'history' | 'journalContext'>): string {
  const facts: string[] = []

  if (input.journalContext?.trim()) {
    facts.push(input.journalContext.trim())
  }

  // Feed ONLY the user's own thoughts (never a "User:/Atlas:" script).
  const history = input.history.filter((m) => m.content.trim().length > 0)
  for (let i = 0; i < history.length; i++) {
    const msg = history[i]
    if (msg.role !== 'user') continue
    const content = msg.content.trim()
    if (SHORT_ANSWER_RE.test(content) && i > 0 && history[i - 1].role === 'assistant') {
      const prevQ = history[i - 1].content.trim().slice(0, 140)
      facts.push(`${content} (in response to: "${prevQ}")`)
    } else {
      facts.push(content)
    }
  }

  return facts.join('\n\n').trim()
}

function buildJournalSourceText(input: JournalPromptInput): string {
  const raw = extractJournalSourceText(input)
  return `SOURCE NOTES (rewrite ONLY what is below — add nothing, drop nothing):\n"""\n${raw}\n"""`
}

export function buildJournalChatMessages(input: JournalPromptInput): ChatMessage[] {
  return [
    { role: 'system', content: JOURNAL_IDENTITY },
    {
      role: 'user',
      content: `${buildJournalSourceText(input)}\n\nRewrite ONLY the exact facts above into smooth, grammatically correct first-person paragraphs. Keep every single detail and add zero invented content.`,
    },
  ]
}

export function buildJournalPrompt(input: JournalPromptInput): string {
  return [JOURNAL_IDENTITY, buildJournalSourceText(input), 'Finished journal entry:'].join('\n\n')
}

export function buildChatMessages(input: PromptInput): ChatMessage[] {
  const mode = input.mode ?? 'memory'
  const systemParts: string[] = [identityFor(mode), `Current date: ${input.currentDate}`]

  if (mode === 'conversation') {
    if (input.context.trim()) {
      systemParts.push(`Journal & memory context:\n\n${input.context}`)
    }
  } else if (mode === 'knowledge') {
    systemParts.push('This question does not use the user\u2019s journal.')
  } else if (input.context.trim()) {
    systemParts.push(`Here are the relevant memories from the user\u2019s journal:\n\n${input.context}`)
  } else {
    systemParts.push('No relevant memories were found in the user\u2019s journal for this question.')
  }

  if (
    mode !== 'knowledge' &&
    mode !== 'conversation' &&
    input.guide &&
    (input.guide.followUpHint || input.guide.transitionToWriting)
  ) {
    const guideParts: string[] = [
      'Speak plainly and warmly — like a real friend, not a chatbot or poet.',
      'You may end with at most one natural follow-up question if it genuinely helps.',
    ]
    if (input.guide.facts.trim()) {
      guideParts.push(`Facts you may draw on:\n${input.guide.facts.trim()}`)
    }
    if (input.guide.followUpHint) {
      guideParts.push(input.guide.followUpHint)
    }
    if (input.guide.transitionToWriting) {
      guideParts.push(
        'If it feels natural, you may gently suggest capturing today\u2019s journal entry in one short sentence.',
      )
    }
    systemParts.push(guideParts.join('\n'))
  }

  const messages: ChatMessage[] = [{ role: 'system', content: systemParts.join('\n\n') }]
  for (const h of input.history) {
    if (h.content.trim()) {
      messages.push({ role: h.role, content: h.content })
    }
  }
  messages.push({ role: 'user', content: input.question })
  return messages
}

export function buildPrompt(input: PromptInput): string {
  const mode = input.mode ?? 'memory'
  const parts: string[] = [identityFor(mode)]

  parts.push(`Current date: ${input.currentDate}`)

  if (mode === 'conversation') {
    if (input.context.trim()) {
      parts.push(`Journal & memory context:\n\n${input.context}`)
    }
  } else if (mode === 'knowledge') {
    // Knowledge questions never carry journal context.
    parts.push('This question does not use the user\u2019s journal.')
  } else if (input.context.trim()) {
    parts.push(`Here are the relevant memories from the user\u2019s journal:\n\n${input.context}`)
  } else {
    parts.push('No relevant memories were found in the user\u2019s journal for this question.')
  }

  const history = renderHistory(input.history)
  if (history) {
    parts.push(`Recent conversation:\n${history}`)
  }

  // Conversation Guide (Milestone 18 + Release 20): never adds journal context for
  // knowledge or pure conversation mode, only ever asks at most one grounded follow-up.
  if (
    mode !== 'knowledge' &&
    mode !== 'conversation' &&
    input.guide &&
    (input.guide.followUpHint || input.guide.transitionToWriting)
  ) {
    const guideParts: string[] = [
      'CONVERSATION GUIDE — speak like a calm companion, never like a chatbot or assistant.',
      'First sense what the user wants right now: emotional support, room to brainstorm, an explanation, help recalling a memory, reflection, or simply company — and meet them there.',
      'Answer or acknowledge directly and briefly. Expand only if it genuinely helps. No preamble.',
      'You MAY end with at most one short, natural follow-up — but only if it truly serves the moment. Sometimes the kindest reply asks nothing at all. Never ask a question just to keep talking.',
      'Rules:',
      '- Base any question ONLY on the facts below or the user\u2019s own message. Never invent details, names, or events.',
      '- Ask about a person, project, place, idea, or feeling the user mentioned. Do not change the subject.',
      '- If you already asked about this, or the user just answered a question, ask nothing.',
      '- Reference something said earlier in this conversation when it fits; never repeat what the user just told you.',
      '- Acknowledge feelings gently when they surface. Vary your sentence and paragraph length, tone, and structure so you don\u2019t sound scripted.',
      '- If unsure whether to ask, stay silent. Never ask more than one question.',
    ]
    if (input.guide.facts.trim()) {
      guideParts.push(`Facts you may draw on:\n${input.guide.facts.trim()}`)
    }
    if (input.guide.followUpHint) {
      guideParts.push(input.guide.followUpHint)
    }
    if (input.guide.transitionToWriting) {
      guideParts.push(
        'If it feels natural, you may also gently suggest capturing today\u2019s journal entry in a single short sentence — but only as part of the same reply, and only if you are not already asking a question.',
      )
    }
    parts.push(guideParts.join('\n'))
  }

  parts.push(`User: ${input.question}`)
  parts.push('Atlas:')

  return parts.join('\n\n')
}
