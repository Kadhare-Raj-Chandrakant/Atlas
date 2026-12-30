import { invoke } from '@tauri-apps/api/core'
import type { EntitySummary, EntityDetail } from './types'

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

export interface EntityAlias {
  id: string
  entityId: string
  entityValue: string
  alias: string
  aliasNormalized: string
  createdAt: string
}

export interface RelatedEntityLink {
  id: string
  entityType: string
  value: string
  relationshipWeight: number
}

interface RelatedEntitiesPayload {
  related: RelatedEntityLink[]
}

export async function getEntities(query?: string): Promise<EntitySummary[]> {
  return invoke<EntitySummary[]>('get_entities', { query: query || null })
}

export async function getEntityDetail(
  entityId: string,
): Promise<EntityDetail | null> {
  return invoke<EntityDetail | null>('get_entity_detail', { entityId })
}

export async function getEntityCard(
  entityId: string,
): Promise<EntityCard | null> {
  return invoke<EntityCard | null>('get_entity_card', { entityId })
}

export async function listEntityAliases(): Promise<EntityAlias[]> {
  return invoke<EntityAlias[]>('list_entity_aliases')
}

export async function addEntityAlias(
  alias: string,
  entityNameOrId: string,
): Promise<EntityAlias | null> {
  return invoke<EntityAlias | null>('add_entity_alias', { alias, entityNameOrId })
}

export async function getRelatedEntityLinks(
  entityId: string,
): Promise<RelatedEntityLink[]> {
  const res = await invoke<RelatedEntitiesPayload | null>('get_related_entities', { entityId })
  return res?.related ?? []
}
