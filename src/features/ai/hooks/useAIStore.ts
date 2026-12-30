import { create } from 'zustand'
import { invoke } from '@tauri-apps/api/core'
import { aiManager } from '../provider-manager'
import type { AIModel, AIStatus, ProviderId } from '../types'

const PROVIDER_KEY = 'atlas-ai-provider'
const MODEL_KEY = 'atlas-ai-model'

function loadProvider(): ProviderId {
  try {
    const stored = localStorage.getItem(PROVIDER_KEY) as ProviderId | null
    if (stored && stored in aiManager.listProviders().reduce<Record<string, true>>((acc, p) => {
      acc[p.id] = true
      return acc
    }, {})) {
      return stored
    }
  } catch {
    // localStorage unavailable
  }
  return 'ollama'
}

function loadModel(): string | null {
  try {
    return localStorage.getItem(MODEL_KEY)
  } catch {
    return null
  }
}

function saveProvider(id: ProviderId): void {
  try {
    localStorage.setItem(PROVIDER_KEY, id)
  } catch {
    // localStorage unavailable
  }
}

function pickDefaultModel(models: AIModel[]): string | null {
  if (models.length === 0) return null
  const local = models.filter((m) => (m.size ?? 0) > 0 && !/cloud/i.test(m.name))
  const candidates = local.length > 0 ? local : models
  // Prefer strong general chat models (qwen2.5 7B, etc.) over tiny 1B or coder-only models.
  const preferred = [
    /^qwen2\.5:7b$/i,
    /^qwen2\.5:latest$/i,
    /llama3|mistral|gemma2/i,
  ]
  for (const re of preferred) {
    const match = candidates.find((m) => re.test(m.name) && !/-coder/i.test(m.name))
    if (match) return match.name
  }
  const nonCoder = candidates.filter((m) => !/-coder/i.test(m.name))
  const pool = nonCoder.length > 0 ? nonCoder : candidates
  const sorted = [...pool].sort((a, b) => (a.size ?? Number.MAX_SAFE_INTEGER) - (b.size ?? Number.MAX_SAFE_INTEGER))
  return sorted[0]?.name ?? null
}

function saveModel(model: string | null): void {
  try {
    if (model) localStorage.setItem(MODEL_KEY, model)
    else localStorage.removeItem(MODEL_KEY)
  } catch {
    // localStorage unavailable
  }
}

interface AIState {
  initialized: boolean
  status: AIStatus
  providerId: ProviderId
  providerName: string
  models: AIModel[]
  model: string | null
  available: boolean
  init: () => Promise<void>
  refresh: () => Promise<void>
  setProvider: (id: ProviderId) => Promise<void>
  setModel: (name: string) => Promise<void>
}

export const useAIStore = create<AIState>((set, get) => ({
  initialized: false,
  status: 'idle',
  providerId: 'ollama',
  providerName: 'Ollama',
  models: [],
  model: null,
  available: false,

  init: async () => {
    if (get().initialized) return

    const providerId = loadProvider()
    const model = loadModel()

    aiManager.setActiveProvider(providerId)
    const provider = aiManager.getProvider(providerId)

    set({ status: 'checking', providerId, providerName: provider.name })

    try {
      let [available, models] = await Promise.all([provider.isAvailable(), provider.listModels()])

      // If Ollama is installed on the machine but not running yet, start it silently once.
      if (!available && providerId === 'ollama') {
        const started = await invoke<boolean>('start_ai_engine_if_installed').catch(() => false)
        if (started) {
          ;[available, models] = await Promise.all([provider.isAvailable(), provider.listModels()])
        }
      }

      let selected: string | null = model
      if (selected && !models.some((m) => m.name === selected)) {
        selected = null
      }
      if (!selected && available && models.length > 0) {
        selected = pickDefaultModel(models)
        if (selected) saveModel(selected)
      }

      provider.setModel(selected)
      if (available && selected && provider.warmUp) {
        // Non-blocking background preload so the first reply doesn't wait for model load/GPU stall.
        void provider.warmUp(selected)
      }

      set({
        initialized: true,
        available,
        status: available ? 'connected' : 'unavailable',
        models,
        model: selected,
      })
    } catch {
      set({
        initialized: true,
        available: false,
        status: 'unavailable',
        models: [],
        model: null,
      })
    }
  },

  refresh: async () => {
    const providerId = get().initialized ? get().providerId : loadProvider()
    aiManager.setActiveProvider(providerId)
    const provider = aiManager.getProvider(providerId)
    set({ status: 'checking', providerId, providerName: provider.name })

    try {
      const [available, models] = await Promise.all([provider.isAvailable(), provider.listModels()])

      let selected = get().model ?? loadModel()
      if (selected && !models.some((m) => m.name === selected)) {
        selected = null
        provider.setModel(null)
        saveModel(null)
      }
      if (!selected && available && models.length > 0) {
        selected = pickDefaultModel(models)
        if (selected) {
          saveModel(selected)
        }
      }
      provider.setModel(selected)
      if (available && selected && provider.warmUp) {
        // Non-blocking background preload so the first reply doesn't wait for model load/GPU stall.
        void provider.warmUp(selected)
      }

      set({
        initialized: true,
        available,
        status: available ? 'connected' : 'unavailable',
        models,
        model: selected,
      })
    } catch {
      set({ available: false, status: 'unavailable', models: [], model: null })
    }
  },

  setProvider: async (id: ProviderId) => {
    aiManager.setActiveProvider(id)
    const provider = aiManager.getProvider(id)
    saveProvider(id)
    set({ providerId: id, providerName: provider.name, status: 'checking', models: [], model: null })
    provider.setModel(null)
    saveModel(null)

    try {
      const [available, models] = await Promise.all([provider.isAvailable(), provider.listModels()])
      set({
        available,
        status: available ? 'connected' : 'unavailable',
        models,
        model: null,
      })
    } catch {
      set({ available: false, status: 'unavailable', models: [], model: null })
    }
  },

  setModel: async (name: string) => {
    const { providerId } = get()
    const provider = aiManager.getProvider(providerId)
    provider.setModel(name)
    saveModel(name)
    set({ model: name })
    if (get().available && provider.warmUp) {
      void provider.warmUp(name)
    }
  },
}))

export const aiAvailable = (): boolean => useAIStore.getState().available
export const currentProvider = (): string => useAIStore.getState().providerName
export const currentModel = (): string | null => useAIStore.getState().model
