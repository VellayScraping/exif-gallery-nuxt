import type { LanguageModel } from 'ai'
import type { AIProviderConfig } from '../composables/useAIConfig'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAI } from '@ai-sdk/openai'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'

// 模型信息接口
export interface AIModel {
  id: string
  name?: string
  description?: string
  created?: number
  owned_by?: string
}

// Accept either a service root or a complete generation endpoint.
export function parseAIEndpoint(raw: string, type: AIProviderConfig['type']) {
  try {
    const url = new URL(raw.trim())
    if (url.username || url.password || url.search || url.hash)
      return null
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
      return null

    const path = url.pathname.replace(/\/+$/, '')
    if (type === 'gemini') {
      const base = path.replace(/\/models(?:\/[^/]+:generateContent)?$/i, '')
      return { baseURL: url.origin + base, format: undefined }
    }
    const suffix = path.match(/\/(chat\/completions|responses|models)$/i)?.[1]?.toLowerCase()
    const format: AIProviderConfig['apiFormat'] = suffix === 'responses' ? 'responses' : suffix === 'chat/completions' ? 'completions' : undefined
    return { baseURL: url.origin + (suffix ? path.slice(0, -suffix.length - 1) : path), format } as const
  }
  catch {
    return null
  }
}

function endpointFor(provider: AIProviderConfig) {
  const fallback = provider.type === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta' : 'https://api.openai.com/v1'
  return parseAIEndpoint(provider.baseURL || fallback, provider.type)
}

export function createAIClient(provider: AIProviderConfig): LanguageModel | null {
  const endpoint = endpointFor(provider)
  if (!endpoint || !provider.apiKey)
    return null

  const options = { baseURL: endpoint.baseURL, apiKey: provider.apiKey }
  if (provider.type === 'gemini')
    return createGoogleGenerativeAI(options)(provider.model || 'gemini-3.1-flash-lite')

  const model = provider.model || 'gpt-4o'
  if ((endpoint.format ?? provider.apiFormat) === 'responses')
    return createOpenAI(options).responses(model)

  return createOpenAICompatible({ ...options, name: provider.id }).chatModel(model)
}

// Discovery is optional. Many compatible services only implement generation.
export async function fetchModels(provider: AIProviderConfig, signal?: AbortSignal): Promise<AIModel[]> {
  const endpoint = endpointFor(provider)
  if (!endpoint || !provider.apiKey)
    return []

  const gemini = provider.type === 'gemini'
  const headers = new Headers()
  if (gemini)
    headers.set('x-goog-api-key', provider.apiKey)
  else
    headers.set('Authorization', `Bearer ${provider.apiKey}`)

  const response = await fetch(`${endpoint.baseURL}/models`, { headers, signal, redirect: 'error' })
  if (!response.ok)
    throw new Error(`HTTP ${response.status}`)

  const data = await response.json() as { models?: unknown, data?: unknown }
  const items: unknown = gemini ? data.models : data.data
  if (!Array.isArray(items))
    return []
  return items.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object')
      return []
    const entry = item as Record<string, unknown>
    const id = gemini ? entry.name ?? entry.baseModelId : entry.id
    if (typeof id !== 'string' || !id.trim())
      return []
    return [{ id: gemini ? id.replace(/^models\//, '') : id }]
  })
}

/**
 * 格式化模型名称用于显示
 */
export function formatModelName(modelId: string | undefined): string {
  if (!modelId)
    return ''
  return modelId
    .split('/')
    .pop() || modelId
}
