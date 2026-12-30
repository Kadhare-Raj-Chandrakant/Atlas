import { useState, useEffect, useRef, useCallback } from 'react'
import { Icon } from '@/shared/ui'
import { cn } from '@/shared/utils/cn'
import { useCoWriterStore, getLastAssistantFinishedAt } from '../store'
import {
  setLiveVoiceDraft,
  commitLiveVoiceDraft,
  clearLiveVoiceDraft,
} from '../services/editor-writing-service'
import {
  RealtimeVoiceSession,
  getVoiceStatus,
  setupVoiceEngine,
  startVoiceServer,
  onVoiceSetupStatus,
  isBargeInCommand,
  looksLikeAtlasReply,
  getPreferredVoiceModel,
  setPreferredVoiceModel,
  getPreferredVoiceLanguage,
  type LiveVoicePhase,
  type VoiceModelId,
  type VoiceStatus,
} from '../services/voice-service'

function getLastAtlasReply(): string {
  const msgs = useCoWriterStore.getState().messages
  for (let i = msgs.length - 1; i >= 0; i--) {
    if (msgs[i].role === 'assistant' && msgs[i].content.trim()) {
      return msgs[i].content
    }
  }
  return ''
}

export function MicButton() {
  const [status, setStatus] = useState<VoiceStatus | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [settingUp, setSettingUp] = useState(false)
  const [setupMessage, setSetupMessage] = useState('')
  const [listening, setListening] = useState(false)
  const [warmingUp, setWarmingUp] = useState(false)
  const [phase, setPhase] = useState<LiveVoicePhase>('listening')
  const [level, setLevel] = useState(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedModel, setSelectedModel] = useState<VoiceModelId>(getPreferredVoiceModel)

  const sessionRef = useRef<RealtimeVoiceSession | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // After the user interrupts Atlas ("wait"/"no"), give them extra calm silence
  // time before auto-sending so they can think and finish their sentence unhurriedly.
  const patientUntilRef = useRef<number>(0)

  const showNotice = useCallback((msg: string, durationMs = 3500) => {
    setNotice(msg)
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = setTimeout(() => setNotice(null), durationMs)
  }, [])

  const stopListening = useCallback(async () => {
    const session = sessionRef.current
    sessionRef.current = null
    setListening(false)
    setLevel(0)
    setPhase('listening')
    clearLiveVoiceDraft(useCoWriterStore.getState().editor)
    if (session) {
      await session.stop()
    }
  }, [])

  useEffect(() => {
    let mounted = true
    getVoiceStatus()
      .then((s) => {
        if (mounted) setStatus(s)
      })
      .catch(() => {})
    return () => {
      mounted = false
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
      void sessionRef.current?.stop()
      clearLiveVoiceDraft(useCoWriterStore.getState().editor)
    }
  }, [])

  useEffect(() => {
    if (!setupOpen || settingUp) return
    function onPointerDown(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setSetupOpen(false)
      }
    }
    document.addEventListener('mousedown', onPointerDown)
    return () => document.removeEventListener('mousedown', onPointerDown)
  }, [setupOpen, settingUp])

  useEffect(() => {
    if (!listening) return
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        e.preventDefault()
        void stopListening()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [listening, stopListening])

  const startListening = useCallback(
    async (activeStatus: VoiceStatus) => {
      const modelId = (activeStatus.activeModel as VoiceModelId | null) ?? selectedModel
      const language = getPreferredVoiceLanguage()

      setWarmingUp(true)
      try {
        await startVoiceServer(modelId, language)
      } catch (err) {
        showNotice(
          err instanceof Error ? err.message : 'Could not start offline voice engine.',
          5000,
        )
        setWarmingUp(false)
        return
      }
      setWarmingUp(false)

      const session = new RealtimeVoiceSession({
        modelId,
        language,
        // Keep the mic LIVE even while Atlas is replying so the user can say
        // "wait", "stop", "no", "hold on" anytime to interrupt immediately!
        getIsPaused: () => false,
        getIsUrgent: () => {
          const st = useCoWriterStore.getState()
          return st.mode === 'conversation' && (st.isWriting || st.isProcessing)
        },
        getSilenceCommitMs: () => {
          const mode = useCoWriterStore.getState().mode
          if (mode === 'conversation') {
            return Date.now() < patientUntilRef.current ? 4000 : 2300
          }
          return 2000
        },
        onLevel: (lvl) => setLevel(lvl),
        onPhase: (nextPhase) => {
          const st = useCoWriterStore.getState()
          if (st.mode === 'conversation' && (st.isWriting || st.isProcessing) && nextPhase === 'listening') {
            setPhase('paused')
          } else {
            setPhase(nextPhase)
          }
        },
        onPartial: (text) => {
          const st = useCoWriterStore.getState()
          if (!st.editor) return
          const atlasBusy = st.mode === 'conversation' && (st.isWriting || st.isProcessing)
          const justReplied =
            st.mode === 'conversation' && Date.now() - getLastAssistantFinishedAt() < 12000

          // Instant voice barge-in: the moment we hear "wait" / "no" / "stop" / "hold on"
          // while Atlas is replying (or right after it cut off a half sentence), halt Atlas
          // and park the cursor at the last letter of what the user was saying.
          if ((atlasBusy || justReplied) && isBargeInCommand(text)) {
            if (st.reopenLastUserTurn()) {
              patientUntilRef.current = Date.now() + 18000
              showNotice('Take your time — I\u2019ll wait until you finish', 3000)
            }
            return
          }
          if (atlasBusy) return
          if (st.mode === 'conversation' && looksLikeAtlasReply(text, getLastAtlasReply())) {
            clearLiveVoiceDraft(st.editor)
            return
          }
          setLiveVoiceDraft(st.editor, text)
        },
        onFinal: (text) => {
          const st = useCoWriterStore.getState()
          if (!st.editor) return
          if (st.mode === 'conversation') {
            const atlasBusy = st.isWriting || st.isProcessing
            const justReplied = Date.now() - getLastAssistantFinishedAt() < 12000
            if ((atlasBusy || justReplied) && isBargeInCommand(text)) {
              clearLiveVoiceDraft(st.editor)
              if (st.reopenLastUserTurn()) {
                patientUntilRef.current = Date.now() + 18000
                showNotice('Take your time — I\u2019ll wait until you finish', 3000)
              }
              return
            }
            if (atlasBusy) {
              clearLiveVoiceDraft(st.editor)
              return
            }
            if (looksLikeAtlasReply(text, getLastAtlasReply())) {
              clearLiveVoiceDraft(st.editor)
              showNotice("Skipped — sounded like reading Atlas's reply")
              return
            }
            clearLiveVoiceDraft(st.editor)
            patientUntilRef.current = 0
            // If the user interrupted earlier and had half-text sitting in the live
            // draft line, combine it cleanly so the finished sentence sends whole!
            const currentDraft = st.editor.state.doc.lastChild?.textContent.trim() ?? ''
            const combined =
              currentDraft && !text.toLowerCase().startsWith(currentDraft.toLowerCase().slice(0, 8))
                ? `${currentDraft} ${text}`
                : text
            void st.sendMessage(combined)
            return
          }
          commitLiveVoiceDraft(st.editor, text, { trailingSpace: true })
        },
        onError: (msg) => {
          showNotice(msg, 4000)
        },
      })

      sessionRef.current = session
      try {
        await session.start()
        setListening(true)
        setPhase('listening')
        showNotice(
          useCoWriterStore.getState().mode === 'conversation'
            ? 'Hands-free talk is live — just speak naturally'
            : 'Live dictation is on — start speaking',
          2600,
        )
      } catch (err) {
        sessionRef.current = null
        const message =
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Microphone permission was denied.'
            : err instanceof Error
              ? err.message
              : 'Could not access the microphone.'
        showNotice(message, 5000)
      }
    },
    [selectedModel, showNotice],
  )

  const handlePrimaryClick = useCallback(async () => {
    if (warmingUp || settingUp) return
    if (listening) {
      await stopListening()
      return
    }
    const latest = status ?? (await getVoiceStatus().catch(() => null))
    if (latest) setStatus(latest)
    if (!latest?.ready) {
      setSetupOpen((v) => !v)
      return
    }
    await startListening(latest)
  }, [listening, settingUp, startListening, status, stopListening, warmingUp])

  const handleSetup = useCallback(
    async (modelId: VoiceModelId) => {
      setSelectedModel(modelId)
      setPreferredVoiceModel(modelId)
      setSettingUp(true)
      setSetupMessage('Preparing offline voice typing...')
      const unlisten = await onVoiceSetupStatus((ev) => setSetupMessage(ev.message))
      try {
        const updated = await setupVoiceEngine(modelId)
        setStatus(updated)
        setSetupOpen(false)
        await startListening(updated)
      } catch (err) {
        setSetupMessage(err instanceof Error ? err.message : String(err))
      } finally {
        unlisten()
        setSettingUp(false)
      }
    },
    [startListening],
  )

  const phaseLabel =
    phase === 'paused'
      ? 'Atlas replying…'
      : phase === 'refining'
        ? 'Refining…'
        : phase === 'speaking'
          ? 'Hearing you'
          : 'Listening'

  return (
    <div ref={containerRef} className="relative flex items-center">
      {notice && (
        <div
          role="status"
          className="absolute bottom-10 right-0 z-50 whitespace-nowrap rounded-lg border border-neutral-800 bg-neutral-950/95 px-3 py-1.5 text-xs text-neutral-300 shadow-xl"
        >
          {notice}
        </div>
      )}

      {setupOpen && (
        <div
          role="dialog"
          aria-label="Enable offline voice typing"
          className="absolute bottom-10 right-0 z-50 w-72 rounded-xl border border-neutral-800 bg-neutral-950/95 p-4 shadow-2xl backdrop-blur-xl"
        >
          <p className="text-sm font-medium text-neutral-100">Enable Live Offline Voice</p>
          <p className="mt-1 text-xs leading-relaxed text-neutral-500">
            Real-time speech typing runs 100% locally with Whisper — zero cloud, zero extra clicks. One-time setup.
          </p>

          <div className="mt-3 space-y-2">
            <button
              type="button"
              disabled={settingUp}
              onClick={() => void handleSetup('base')}
              className="flex w-full items-center justify-between rounded-lg border border-primary-600/60 bg-primary-950/40 px-3 py-2.5 text-left transition-colors hover:border-primary-500 disabled:opacity-50"
            >
              <div>
                <p className="text-xs font-medium text-neutral-100">Multilingual (Recommended)</p>
                <p className="text-[11px] text-neutral-400">English, Hindi & more · ~142 MB</p>
              </div>
              <span className="text-[11px] text-primary-300">Setup</span>
            </button>

            <button
              type="button"
              disabled={settingUp}
              onClick={() => void handleSetup('tiny.en')}
              className="flex w-full items-center justify-between rounded-lg border border-neutral-800 bg-neutral-900/60 px-3 py-2.5 text-left transition-colors hover:border-neutral-700 disabled:opacity-50"
            >
              <div>
                <p className="text-xs font-medium text-neutral-200">Light English (Fastest)</p>
                <p className="text-[11px] text-neutral-500">Quickest live typing · ~75 MB</p>
              </div>
              <span className="text-[11px] text-neutral-400">Setup</span>
            </button>
          </div>

          {setupMessage && (
            <p className="mt-3 text-[11px] leading-snug text-primary-300">{setupMessage}</p>
          )}
        </div>
      )}

      <button
        type="button"
        onClick={() => void handlePrimaryClick()}
        disabled={warmingUp || settingUp}
        aria-label={
          listening
            ? 'Turn off hands-free voice typing'
            : warmingUp
              ? 'Starting offline voice engine'
              : 'Turn on hands-free voice typing'
        }
        aria-pressed={listening}
        title={listening ? 'Live voice on — click or press Esc to turn off' : 'Hands-free offline voice'}
        className={cn(
          'inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-xs font-medium transition-colors',
          listening
            ? phase === 'speaking'
              ? 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200 hover:bg-emerald-950/70'
              : phase === 'paused'
                ? 'border-primary-500/40 bg-primary-950/40 text-primary-200'
                : 'border-emerald-700/50 bg-emerald-950/30 text-emerald-300 hover:bg-emerald-950/50'
            : warmingUp
              ? 'border-primary-500/40 bg-primary-950/40 text-primary-200'
              : 'border-neutral-800 bg-neutral-900/70 text-neutral-400 hover:border-neutral-700 hover:text-neutral-200',
          (warmingUp || settingUp) && 'cursor-wait opacity-85',
        )}
      >
        {warmingUp ? (
          <>
            <Icon name="sync" size={13} className="animate-spin" aria-hidden="true" />
            <span>Starting…</span>
          </>
        ) : listening ? (
          <>
            <span className="flex h-3 items-end gap-[2px]" aria-hidden="true">
              {[0.5, 1, 0.7].map((mult, idx) => (
                <span
                  key={idx}
                  className={cn(
                    'w-[2px] rounded-full transition-all duration-75',
                    phase === 'paused' ? 'bg-primary-400/60' : 'bg-emerald-400',
                  )}
                  style={{
                    height: `${
                      phase === 'paused'
                        ? 3
                        : Math.max(3, Math.round(level * 12 * mult))
                    }px`,
                  }}
                />
              ))}
            </span>
            <span>{phaseLabel}</span>
          </>
        ) : (
          <Icon name="mic" size={14} aria-hidden="true" />
        )}
      </button>
    </div>
  )
}
