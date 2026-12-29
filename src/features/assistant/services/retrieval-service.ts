import { invoke } from '@tauri-apps/api/core'

interface EntryPayload {
  id: string
  date: string
  title: string
  contentText: string
}

export interface EntryRef {
  id: string
  date: string
  contentText: string
}

export interface MemoryChunkResult {
  entryId: string
  date: string
  snippet: string
  rank: number
}

export interface EntitySnippet {
  date: string
  snippet: string
}

export interface EntityCard {
  id: string
  entityType: string
  value: string
  firstDate: string
  firstSnippet: string
  lastDate: string
  mentionCount: number
  linkedEntities: string[]
  recentSnippets: EntitySnippet[]
}

export function formatEntityCard(card: EntityCard): string {
  const lines = [
    `Entity: ${card.value} (${card.entityType})`,
    `Mentions: ${card.mentionCount} | First: ${card.firstDate} | Last: ${card.lastDate}`,
    `First mention (${card.firstDate}): "${card.firstSnippet}"`,
  ]
  if (card.linkedEntities.length > 0) {
    lines.push(`Linked: ${card.linkedEntities.join(', ')}`)
  }
  if (card.recentSnippets.length > 0) {
    lines.push('Recent:')
    for (const s of card.recentSnippets) {
      lines.push(`- ${s.date}: "${s.snippet}"`)
    }
  }
  return lines.join('\n')
}

export async function getMatchingEntityCards(message: string, maxCards = 3): Promise<EntityCard[]> {
  return invoke<EntityCard[]>('get_matching_entity_cards', { message, maxCards })
}

export interface EntityAlias {
  id: string
  entityId: string
  entityValue: string
  alias: string
  aliasNormalized: string
  createdAt: string
}

export async function addEntityAlias(
  alias: string,
  entityNameOrId: string,
): Promise<EntityAlias | null> {
  return invoke<EntityAlias | null>('add_entity_alias', { alias, entityNameOrId })
}

export async function listEntityAliases(): Promise<EntityAlias[]> {
  return invoke<EntityAlias[]>('list_entity_aliases')
}

function toEntryRef(p: EntryPayload): EntryRef {
  return { id: p.id, date: p.date, contentText: p.contentText.slice(0, 500) }
}

export async function findEntryByDate(date: string): Promise<EntryRef | null> {
  const result = await invoke<EntryPayload | null>('load_entry_by_date', { date })
  return result ? toEntryRef(result) : null
}

export async function findEntriesBetweenDates(from: string, to: string, limit = 50): Promise<EntryRef[]> {
  const result = await invoke<EntryPayload[]>('find_entries_between_dates', { fromDate: from, toDate: to, limit })
  return result.map(toEntryRef)
}

export async function findRecentEntries(days: number, limit = 50): Promise<EntryRef[]> {
  const result = await invoke<EntryPayload[]>('find_recent_entries', { days, limit })
  return result.map(toEntryRef)
}

export async function findEntriesByEntity(entityName: string, limit = 50): Promise<EntryRef[]> {
  const result = await invoke<EntryPayload[]>('find_entries_by_entity_name', { entityName, limit })
  return result.map(toEntryRef)
}

export async function searchMemoryChunks(query: string, limit = 10): Promise<MemoryChunkResult[]> {
  return invoke<MemoryChunkResult[]>('search_memory_chunks', { query, limit })
}
