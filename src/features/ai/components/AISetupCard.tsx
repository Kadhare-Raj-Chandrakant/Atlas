import { useState, useEffect } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { useAIStore } from '../hooks/useAIStore'
import { aiManager } from '../provider-manager'

interface RecommendedModel {
  id: string
  label: string
  note: string
}

const RECOMMENDED_MODELS: RecommendedModel[] = [
  {
    id: 'qwen2.5:7b',
    label: 'Standard',
    note: 'Smarter, warmer conversations · ~4.4 GB',
  },
  {
    id: 'gemma3:1b',
    label: 'Light',
    note: 'Faster on older / low-RAM laptops · ~0.8 GB',
  },
]

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return ''
  const gb = bytes / (1024 * 1024 * 1024)
  if (gb >= 1) return `${gb.toFixed(1)} GB`
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

interface AISetupCardProps {
  compact?: boolean
  onReady?: () => void
}

export function AISetupCard({ compact = false, onReady }: AISetupCardProps) {
  const [selectedId, setSelectedId] = useState(RECOMMENDED_MODELS[0].id)
  const [busy, setBusy] = useState(false)
  const [stageText, setStageText] = useState('')
  const [percent, setPercent] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const refresh = useAIStore((s) => s.refresh)
  const setModel = useAIStore((s) => s.setModel)
  const available = useAIStore((s) => s.available)
  const models = useAIStore((s) => s.models)

  useEffect(() => {
    let unlisten: (() => void) | undefined
    listen<{ stage: string; message: string }>('ai-setup-status', (ev) => {
      if (ev.payload?.message) setStageText(ev.payload.message)
    })
      .then((fn) => {
        unlisten = fn
      })
      .catch(() => {})
    return () => {
      if (unlisten) unlisten()
    }
  }, [])

  async function handleEnable() {
    setBusy(true)
    setError(null)
    setPercent(null)
    try {
      setStageText(available ? 'Checking AI engine…' : 'Setting up Atlas AI…')
      await invoke<string>('ensure_ai_engine')

      // Check if the chosen model is already downloaded.
      const provider = aiManager.getProvider('ollama')
      const currentModels = await provider.listModels()
      const alreadyPresent = currentModels.some((m) => m.name === selectedId)

      if (!alreadyPresent) {
        if (!provider.pullModel) {
          throw new Error('Model download is unavailable for this provider.')
        }
        setStageText('Downloading AI model…')
        await provider.pullModel(selectedId, (p) => {
          setPercent(p.percent)
          const size =
            p.completedBytes && p.totalBytes
              ? ` · ${formatBytes(p.completedBytes)} / ${formatBytes(p.totalBytes)}`
              : ''
          const statusLabel = p.status.replace(/^pulling\s+/i, 'Downloading ')
          setStageText(`${statusLabel}${p.percent !== null ? ` (${p.percent}%)` : ''}${size}`)
        })
      }

      setStageText('Starting up…')
      setPercent(100)
      await refresh()
      await setModel(selectedId)
      setStageText('Atlas AI is ready.')
      onReady?.()
    } catch (err) {
      console.error('Atlas AI setup error:', err)
      setError(err instanceof Error ? err.message : String(err))
      setStageText('')
      setPercent(null)
    } finally {
      setBusy(false)
    }
  }

  const alreadyHasModel = models.some((m) => m.name === selectedId)

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 space-y-4">
      <div className="space-y-1">
        <h3 className="text-sm font-medium text-neutral-100">
          {compact ? 'Enable Atlas AI' : 'One-click local AI setup'}
        </h3>
        <p className="text-xs leading-relaxed text-neutral-500">
          Runs entirely on your device — no account, no cloud, no terminal. One-time setup.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {RECOMMENDED_MODELS.map((m) => {
          const active = selectedId === m.id
          return (
            <button
              key={m.id}
              type="button"
              disabled={busy}
              onClick={() => setSelectedId(m.id)}
              className={`rounded-lg border px-3 py-2.5 text-left transition-colors ${
                active
                  ? 'border-primary-500/60 bg-primary-500/10 text-neutral-100'
                  : 'border-neutral-800 bg-neutral-950/40 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200'
              } disabled:opacity-60`}
            >
              <div className="flex items-center justify-between gap-2 text-xs font-medium">
                <span>{m.label}</span>
                <span className="font-mono text-[10px] text-neutral-500">{m.id}</span>
              </div>
              <p className="mt-1 text-[11px] text-neutral-500">{m.note}</p>
            </button>
          )
        })}
      </div>

      {busy && (
        <div className="space-y-2">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-800">
            <div
              className={`h-full rounded-full bg-primary-400 transition-all duration-300 ${
                percent === null ? 'w-1/3 animate-pulse' : ''
              }`}
              style={percent !== null ? { width: `${percent}%` } : undefined}
            />
          </div>
          <p className="text-xs tabular-nums text-neutral-400">{stageText}</p>
        </div>
      )}

      {error && <p className="text-xs text-rose-400">{error}</p>}

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleEnable()}
        className="w-full rounded-lg bg-primary-500 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-primary-400 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy
          ? 'Setting up…'
          : alreadyHasModel && available
            ? `Use ${selectedId}`
            : 'Enable Atlas AI'}
      </button>
    </div>
  )
}
