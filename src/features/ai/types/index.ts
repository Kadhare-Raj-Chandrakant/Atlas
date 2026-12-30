export type ProviderId = 'ollama' | 'openai' | 'claude' | 'gemini' | 'lmstudio'

export interface AIModel {
  name: string
  size?: number
  modifiedAt?: string
  digest?: string
}

export interface AIProviderInfo {
  id: ProviderId
  name: string
  isLocal: boolean
  implemented: boolean
}

export type AIStatus = 'idle' | 'checking' | 'connected' | 'unavailable'

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ModelPullProgress {
  status: string
  percent: number | null
  completedBytes?: number
  totalBytes?: number
}

export interface GenerationOptions {
  numCtx?: number
  numPredict?: number
  temperature?: number
}

export interface AIProvider {
  readonly id: ProviderId
  readonly name: string
  readonly isLocal: boolean
  readonly implemented: boolean
  initialize(): Promise<void>
  isAvailable(): Promise<boolean>
  listModels(): Promise<AIModel[]>
  currentModel(): string | null
  setModel(model: string | null): void
  generate(prompt: string, model?: string, options?: GenerationOptions): Promise<string>
  streamGenerate(
    prompt: string,
    model: string | undefined,
    onToken: (token: string) => void,
    options?: GenerationOptions,
  ): Promise<string>
  chat?(messages: ChatMessage[], model?: string, options?: GenerationOptions): Promise<string>
  streamChat?(
    messages: ChatMessage[],
    model: string | undefined,
    onToken: (token: string) => void,
    options?: GenerationOptions,
  ): Promise<string>
  /** Silently preload the selected model into memory so the first reply is fast. */
  warmUp?(model?: string): Promise<void>
  /** Download a model locally with live progress updates. */
  pullModel?(
    model: string,
    onProgress: (progress: ModelPullProgress) => void,
  ): Promise<void>
}
