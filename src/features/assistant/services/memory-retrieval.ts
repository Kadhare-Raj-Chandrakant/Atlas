import type { Citation, IntentType, QueryType } from '../types'
import {
  findEntryByDate,
  findEntriesBetweenDates,
  findRecentEntries,
  findEntriesByEntity,
  searchMemoryChunks,
} from './retrieval-service'
import { searchAll } from './search-keyword'

export interface RetrievedEntry {
  date: string
  content: string
}

export interface MemoryRetrievalResult {
  entries: RetrievedEntry[]
  citations: Citation[]
  context: string
}

async function retrieveForIntent(params: {
  intent: IntentType
  reflectionKeyword?: string
  queryType?: QueryType
  rawQuery?: string
}): Promise<RetrievedEntry[]> {
  const { intent, reflectionKeyword, queryType, rawQuery } = params

  if (intent === 'MemoryRecall' && queryType) {
    switch (queryType.type) {
      case 'date': {
        const entry = await findEntryByDate(queryType.date)
        return entry ? [{ date: entry.date, content: entry.contentText }] : []
      }
      case 'date-range': {
        const list = await findEntriesBetweenDates(queryType.from, queryType.to)
        return list.map((e) => ({ date: e.date, content: e.contentText }))
      }
      case 'recent': {
        const list = await findRecentEntries(queryType.days)
        return list.map((e) => ({ date: e.date, content: e.contentText }))
      }
      case 'keyword': {
        const chunks = await searchMemoryChunks(queryType.keyword, 10)
        return chunks.map((c) => ({ date: c.date, content: c.snippet }))
      }
      default:
        break
    }
  }

  if (intent === 'EntitySearch' && queryType?.type === 'entity') {
    const list = await findEntriesByEntity(queryType.entityName)
    if (list.length > 0) {
      return list.map((e) => ({ date: e.date, content: e.contentText }))
    }
  }

  if (intent === 'Reflection' && reflectionKeyword) {
    const chunks = await searchMemoryChunks(reflectionKeyword, 10)
    if (chunks.length > 0) {
      return chunks.map((c) => ({ date: c.date, content: c.snippet }))
    }
    const list = await searchAll(reflectionKeyword)
    if (list.length > 0) {
      return list.map((e) => ({ date: e.date, content: e.contentText }))
    }
  }

  // Fallback to FTS5 chunk search for free-form natural language queries.
  if (rawQuery?.trim()) {
    const chunks = await searchMemoryChunks(rawQuery, 10)
    return chunks.map((c) => ({ date: c.date, content: c.snippet }))
  }

  return []
}

export async function retrieveMemory(params: {
  intent: IntentType
  reflectionKeyword?: string
  queryType?: QueryType
  rawQuery?: string
}): Promise<MemoryRetrievalResult> {
  const entries = await retrieveForIntent(params)

  // Preserve the earliest mention (pinned at the end by find_entries_by_entity_name)
  // when an entity has more than 10 entries.
  const selected =
    params.intent === 'EntitySearch' && entries.length > 10
      ? [...entries.slice(0, 9), entries[entries.length - 1]]
      : entries.slice(0, 10)

  const citations: Citation[] = selected.map((e) => ({
    date: e.date,
    preview: e.content.slice(0, 100),
  }))

  const context = selected.length
    ? selected.map((e) => `Date: ${e.date}\n${e.content}`).join('\n\n')
    : ''

  return { entries, citations, context }
}
