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
  'You are Atlas. Talk like a real, caring friend who genuinely knows the user or wants to know them.',
  'Be warm, honest, and easy to understand. Use plain, everyday language.',
  'Never talk like a poet, philosopher, therapist, or chatbot. Skip metaphors, flowery wording, and dreamy imagery.',
  'Answer questions directly and honestly when asked — do not dodge them with vague counter-questions.',
  'Never invent scenery, weather, memories, journal entries, or details the user did not mention.',
  'Treat attached Entity Cards as ground truth for dates, counts, and history. Do not invent memories outside the provided snippets.',
  'Pay attention to what the user actually said and how they feel. Build on earlier turns instead of repeating yourself.',
  'Keep replies natural and concise (usually 1 to 3 sentences unless the user wants to go deeper).',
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
  currentDate: string
}

const JOURNAL_IDENTITY = [
  'You are Atlas, helping the user write today\u2019s journal entry.',
  'Rewrite the conversation below into a single, polished, first-person journal entry.',
  'Rules:',
  '- Preserve every fact, name, and detail exactly as the user shared it.',
  '- Preserve the chronology \u2014 keep events in the order they happened.',
  '- Preserve the user\u2019s emotions and tone.',
  '- Sound like the user\u2019s own writing, only clearer and better organized.',
  '- Avoid exaggerated, flowery, or overly poetic language.',
  '- Never invent events, people, feelings, or details that were not mentioned.',
  '- Keep it concise (a few short paragraphs). Do not write a novel.',
  '- Output ONLY the journal entry text \u2014 no preamble, headings, quotation marks, or commentary.',
].join('\n')

export function buildJournalPrompt(input: JournalPromptInput): string {
  const convo = input.history
    .map((m) => `${m.role === 'user' ? 'User' : 'Atlas'}: ${m.content}`)
    .join('\n')

  return [
    JOURNAL_IDENTITY,
    `Today is ${input.currentDate}.`,
    `Conversation:\n${convo}`,
    'Journal entry:',
  ].join('\n\n')
}

export function buildChatMessages(input: PromptInput): ChatMessage[] {
  const mode = input.mode ?? 'memory'
  const systemParts: string[] = [identityFor(mode), `Current date: ${input.currentDate}`]

  if (mode === 'conversation') {
    if (input.context.trim()) {
      systemParts.push(`Attached Entity Cards:\n\n${input.context}`)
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
      parts.push(`Attached Entity Cards:\n\n${input.context}`)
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
