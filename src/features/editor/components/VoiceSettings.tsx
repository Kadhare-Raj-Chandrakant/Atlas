import { useEffect, useState } from 'react'
import { Icon } from '@/shared/ui'
import { cn } from '@/shared/utils/cn'
import {
  getVoiceStatus,
  setupVoiceEngine,
  onVoiceSetupStatus,
  getPreferredVoiceModel,
  setPreferredVoiceModel,
  getPreferredVoiceLanguage,
  setPreferredVoiceLanguage,
  stopVoiceServer,
  type VoiceLanguageId,
  type VoiceModelId,
  type VoiceStatus,
} from '../services/voice-service'

const MODELS: Array<{ id: VoiceModelId; name: string; desc: string; size: string }> = [
  {
    id: 'base',
    name: 'Multilingual (Recommended)',
    desc: 'Supports English, Hindi & more — balanced accuracy and live speed',
    size: '~142 MB',
  },
  {
    id: 'tiny.en',
    name: 'Light English (Fastest)',
    desc: 'Quickest real-time live typing on any laptop (English only)',
    size: '~75 MB',
  },
]

const LANGUAGES: Array<{ id: VoiceLanguageId; label: string; hint: string }> = [
  { id: 'en', label: 'English (Fastest)', hint: '~2× faster live typing' },
  { id: 'auto', label: 'Auto-detect', hint: 'English, Hindi & multilingual' },
]

export function VoiceSettings() {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [selected, setSelected] = useState<VoiceModelId>(getPreferredVoiceModel)
  const [language, setLanguage] = useState<VoiceLanguageId>(getPreferredVoiceLanguage)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  useEffect(() => {
    void getVoiceStatus().then(setStatus).catch(() => {})
  }, [])

  const handleInstallOrSelect = async (modelId: VoiceModelId) => {
    setSelected(modelId)
    setPreferredVoiceModel(modelId)

    if (status?.engineInstalled && status.installedModels.includes(modelId)) {
      await stopVoiceServer().catch(() => {})
      setStatus({ ...status, activeModel: modelId, ready: true })
      setMessage(`Switched active voice model to ${modelId}.`)
      return
    }

    setBusy(true)
    setMessage('Preparing offline voice engine...')
    const unlisten = await onVoiceSetupStatus((ev) => setMessage(ev.message))
    try {
      const next = await setupVoiceEngine(modelId)
      setStatus(next)
      setMessage('Live offline voice is ready — click the mic button in your journal to talk.')
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err))
    } finally {
      unlisten()
      setBusy(false)
    }
  }

  const handleLanguage = async (lang: VoiceLanguageId) => {
    setLanguage(lang)
    setPreferredVoiceLanguage(lang)
    await stopVoiceServer().catch(() => {})
    setMessage(
      lang === 'auto'
        ? 'Voice set to Auto-detect (English, Hindi & more).'
        : 'Voice set to English (fastest live typing).',
    )
  }

  return (
    <section className="space-y-4">
      <header className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-100">
            Live Offline Voice
          </h2>
          <p className="mt-1 text-sm text-neutral-500">
            Speak naturally and watch words appear live in your journal — and hands-free back-and-forth in Conversation Mode. Audio never leaves your PC.
          </p>
        </div>

        {status?.ready ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-emerald-700/40 bg-emerald-900/20 px-2.5 py-1 text-xs font-medium text-emerald-300">
            <Icon name="check" size={12} aria-hidden="true" />
            Ready
          </span>
        ) : (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-neutral-700 bg-neutral-800/50 px-2.5 py-1 text-xs font-medium text-neutral-400">
            Not set up
          </span>
        )}
      </header>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {MODELS.map((m) => {
          const installed = status?.installedModels.includes(m.id) ?? false
          const active = selected === m.id && installed
          return (
            <button
              key={m.id}
              type="button"
              disabled={busy}
              onClick={() => void handleInstallOrSelect(m.id)}
              className={cn(
                'flex flex-col items-start gap-1 rounded-lg border px-4 py-3 text-left transition-colors disabled:opacity-50',
                active
                  ? 'border-primary-600 bg-primary-900/20 text-neutral-100'
                  : 'border-neutral-800 bg-neutral-900/50 text-neutral-300 hover:border-neutral-700',
              )}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="text-sm font-medium">{m.name}</span>
                <span className="text-[11px] text-neutral-500">
                  {installed ? (active ? 'Active' : 'Installed') : m.size}
                </span>
              </div>
              <span className="text-xs text-neutral-500">{m.desc}</span>
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-800 bg-neutral-900/40 px-4 py-3">
        <div>
          <p className="text-xs font-medium text-neutral-200">Spoken Language</p>
          <p className="text-[11px] text-neutral-500">
            {LANGUAGES.find((l) => l.id === language)?.hint}
          </p>
        </div>
        <div className="flex rounded-lg border border-neutral-800 bg-neutral-950/60 p-0.5">
          {LANGUAGES.map((l) => (
            <button
              key={l.id}
              type="button"
              onClick={() => void handleLanguage(l.id)}
              className={cn(
                'rounded-md px-3 py-1 text-xs transition-colors',
                language === l.id
                  ? 'bg-neutral-800 text-neutral-100'
                  : 'text-neutral-500 hover:text-neutral-300',
              )}
            >
              {l.id === 'en' ? 'English' : 'Auto-detect'}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <p className="text-xs text-primary-300">{message}</p>
      )}
    </section>
  )
}
