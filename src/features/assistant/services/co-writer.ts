import { aiManager } from '../../ai/provider-manager'
import { useAIStore } from '../../ai/hooks/useAIStore'
import {
  buildJournalChatMessages,
  buildJournalPrompt,
  extractJournalSourceText,
} from './prompt-builder'

export interface JournalGenerationInput {
  history: { role: 'user' | 'assistant'; content: string }[]
  journalContext?: string
  onToken: (token: string) => void
}

function cleanJournalOutput(raw: string): string {
  return raw
    .trim()
    .replace(/^(?:here(?:'s| is)\s+(?:your|the)\s+(?:journal\s+entry|story|entry|polished\s+text|rewritten\s+text)[:\s-]*\n+)/i, '')
    .replace(/^\s*(?:[-*]\s*)?\*\*(?:User|Atlas|Me|You):\*\*\s*/gim, '')
    .replace(/^\s*(?:User|Atlas):\s*/gim, '')
    .replace(/^"""\s*|\s*"""$/g, '')
    .replace(/^["\u201C]([\s\S]*)["\u201D]$/, '$1')
    .trim()
}

/**
 * Decides WHAT to write: strictly copy-edits ALL of this session's raw notes
 * and user turns into clean, flowing first-person paragraphs — preserving every
 * single detail and dynamically bounding output length so local models cannot
 * hallucinate fictional filler.
 */
export async function generateJournalEntry(input: JournalGenerationInput): Promise<string> {
  const model = useAIStore.getState().model
  if (!model) {
    throw new Error('No AI model selected')
  }

  const sourceText = extractJournalSourceText({
    history: input.history,
    journalContext: input.journalContext,
  })
  const sourceWords = sourceText.split(/\s+/).filter(Boolean).length
  if (sourceWords < 3) {
    throw new Error('Write or say a few sentences first before polishing into a journal entry.')
  }

  // Keep numCtx at 2048 so Ollama reuses the hot model in RAM.
  // Scale numPredict tightly to source length & drop temperature to 0.1 for zero fiction.
  const journalOptions = {
    numCtx: 2048,
    numPredict: Math.min(900, Math.max(80, Math.round(sourceWords * 1.75) + 45)),
    temperature: 0.1,
  }

  const promptInput = {
    history: input.history,
    journalContext: input.journalContext,
    currentDate: new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    }),
  }

  const provider = aiManager.getProvider()

  if (provider.streamChat || provider.chat) {
    const messages = buildJournalChatMessages(promptInput)
    if (provider.streamChat) {
      try {
        const streamed = await provider.streamChat(messages, model, input.onToken, journalOptions)
        if (streamed) return cleanJournalOutput(streamed)
      } catch {
        // fall through to non-streaming chat / generate
      }
    }
    if (provider.chat) {
      try {
        const chatted = await provider.chat(messages, model, journalOptions)
        if (chatted) return cleanJournalOutput(chatted)
      } catch {
        // fall through to generate
      }
    }
  }

  const prompt = buildJournalPrompt(promptInput)

  try {
    const streamed = await provider.streamGenerate(prompt, model, input.onToken, journalOptions)
    if (streamed) return cleanJournalOutput(streamed)
  } catch {
    // streaming failed — fall through to non-streaming generate
  }

  const generated = await provider.generate(prompt, model, journalOptions)
  if (generated) return cleanJournalOutput(generated)

  throw new Error('AI provider returned an empty response')
}
