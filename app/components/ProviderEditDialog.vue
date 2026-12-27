<script setup lang="ts">
import type { AIProviderConfig, ProviderType } from '../composables/useAIConfig'
import { fetchModels, parseAIEndpoint } from '../utils/aiProviders'

interface Props {
  provider?: AIProviderConfig
  open?: boolean
}

const props = withDefaults(defineProps<Props>(), {
  provider: undefined,
  open: false,
})

const emit = defineEmits<{
  'update:open': [value: boolean]
  'save': [provider: Omit<AIProviderConfig, 'id' | 'createdAt'>]
}>()

// 表单状态
const isEditing = computed(() => !!props.provider)
const providerId = computed(() => props.provider?.id || `custom-${Date.now()}`)

const name = ref(props.provider?.name || '')
const type = ref<ProviderType>(props.provider?.type || 'openai')
const apiKey = ref(props.provider?.apiKey || '')
const baseUrl = ref(props.provider?.baseURL || '')
const model = ref(props.provider?.model || '')
const apiFormat = ref<'completions' | 'responses'>(props.provider?.apiFormat || 'completions')
const protocol = computed({
  get: () => type.value === 'gemini' ? 'gemini' as const : apiFormat.value,
  set: (value: 'completions' | 'responses' | 'gemini') => {
    type.value = value === 'gemini' ? 'gemini' : 'openai'
    if (value !== 'gemini')
      apiFormat.value = value
  },
})
const availableModels = ref<string[]>([])
const isLoadingModels = ref(false)
const endpoint = computed(() => parseAIEndpoint(baseUrl.value, type.value))
const canSave = computed(() => !!(name.value.trim() && model.value.trim() && apiKey.value.trim() && endpoint.value))
const discoveryFailed = ref(false)
let pending: AbortController | undefined

function clearDiscovery() {
  pending?.abort()
  availableModels.value = []
  discoveryFailed.value = false
  isLoadingModels.value = false
}

watch([apiKey, baseUrl, type], clearDiscovery)
onBeforeUnmount(clearDiscovery)
watch(baseUrl, (raw) => {
  if (providerId.value === 'openai' || providerId.value === 'gemini')
    return
  if (/\/models\/[^/]+:generateContent\/?$/i.test(raw.trim()))
    type.value = 'gemini'
  else if (/\/(?:chat\/completions|responses)\/?$/i.test(raw.trim()))
    type.value = 'openai'
})
watch(endpoint, (value) => {
  if (value?.format)
    apiFormat.value = value.format
})

async function fetchModelsList() {
  if (!apiKey.value.trim() || !endpoint.value)
    return
  clearDiscovery()
  const controller = new AbortController()
  pending = controller
  isLoadingModels.value = true
  try {
    const models = await fetchModels({
      id: 'temp',
      name: name.value.trim(),
      type: type.value,
      apiKey: apiKey.value.trim(),
      baseURL: endpoint.value.baseURL,
      enabled: false,
      createdAt: Date.now(),
    }, controller.signal)
    if (!controller.signal.aborted) {
      availableModels.value = models.map(m => m.id)
      discoveryFailed.value = !models.length
    }
  }
  catch {
    if (!controller.signal.aborted)
      discoveryFailed.value = true
  }
  finally {
    if (!controller.signal.aborted)
      isLoadingModels.value = false
  }
}

// 保存
function handleSave() {
  if (!canSave.value || !endpoint.value) {
    return
  }

  emit('save', {
    name: name.value.trim(),
    type: type.value,
    apiKey: apiKey.value.trim(),
    baseURL: endpoint.value.baseURL,
    model: model.value.trim(),
    enabled: props.provider?.enabled ?? true,
    apiFormat: type.value === 'openai' ? endpoint.value.format ?? apiFormat.value : undefined,
  })

  // 重置表单
  resetForm()
  emit('update:open', false)
}

// 取消
function handleCancel() {
  resetForm()
  emit('update:open', false)
}

// 重置表单
function resetForm() {
  name.value = ''
  type.value = 'openai'
  apiKey.value = ''
  baseUrl.value = ''
  model.value = ''
  apiFormat.value = 'completions'
  clearDiscovery()
}

// 监听 open 变化，重置表单
watch(() => props.open, (isOpen) => {
  if (isOpen && props.provider) {
    // 编辑模式，填充数据
    name.value = props.provider.name
    type.value = props.provider.type
    apiKey.value = props.provider.apiKey
    baseUrl.value = props.provider.baseURL || (props.provider.type === 'openai' ? 'https://api.openai.com/v1' : 'https://generativelanguage.googleapis.com/v1beta')
    model.value = props.provider.model || ''
    apiFormat.value = props.provider.apiFormat || 'completions'
    clearDiscovery()
  }
  else if (!isOpen) {
    // 关闭时重置
    resetForm()
  }
})
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogContent class="max-h-[90dvh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{{ isEditing ? $t('ai_config.edit_provider') : $t('ai_config.custom_api') }}</DialogTitle>
        <DialogDescription>
          {{ isEditing ? $t('ai_config.edit_provider_desc') : $t('ai_config.custom_desc') }}
        </DialogDescription>
      </DialogHeader>
      <div class="py-4 flex flex-col gap-4">
        <!-- 供应商名称 -->
        <div>
          <Label for="provider-name">{{ $t('ai_config.provider_name') }}</Label>
          <Input
            id="provider-name"
            v-model="name"
            :placeholder="$t('ai_config.provider_name_placeholder')"
            :disabled="isEditing && providerId === 'openai' || providerId === 'gemini'"
          />
        </div>

        <!-- Base URL -->
        <div>
          <Label for="provider-base-url">{{ $t('ai_config.base_url') }}</Label>
          <Input
            id="provider-base-url"
            v-model="baseUrl"
            type="url"
            spellcheck="false"
            :placeholder="$t('ai_config.base_url_placeholder')"
          />
          <p class="text-xs mt-1" :class="baseUrl && !endpoint ? 'text-destructive' : 'text-muted-foreground'">
            {{ $t(baseUrl && !endpoint ? 'ai_config.invalid_url' : 'ai_config.endpoint_hint') }}
          </p>
        </div>

        <div v-if="providerId !== 'gemini'">
          <Label for="provider-protocol">{{ $t('ai_config.provider_type') }}</Label>
          <Select v-model="protocol" :disabled="!!endpoint?.format || /:generateContent\/?$/i.test(baseUrl.trim())">
            <SelectTrigger id="provider-protocol">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="completions">
                Chat Completions
              </SelectItem>
              <SelectItem value="responses">
                Responses
              </SelectItem>
              <SelectItem v-if="providerId !== 'openai'" value="gemini">
                Gemini GenerateContent
              </SelectItem>
            </SelectContent>
          </Select>
        </div>

        <!-- API Key -->
        <div>
          <Label for="provider-api-key">{{ $t('ai_config.secret_key') }}</Label>
          <Input
            id="provider-api-key"
            v-model="apiKey"
            type="password"
            :placeholder="$t('ai_config.secret_key_placeholder')"
          />
        </div>

        <!-- 模型 -->
        <div>
          <div class="mb-1 flex items-center justify-between">
            <Label for="provider-model">{{ $t('ai_config.model') }}</Label>
            <Button
              v-if="apiKey"
              variant="ghost"
              size="sm"
              class="text-xs h-6"
              :disabled="isLoadingModels || !endpoint || !apiKey.trim()"
              @click="fetchModelsList"
            >
              <div
                :class="isLoadingModels ? 'i-lucide-loader-2 animate-spin' : 'i-lucide-refresh-cw'"
                class="mr-1"
              />
              {{ $t('ai_config.fetch_models') }}
            </Button>
          </div>
          <Input
            id="provider-model"
            v-model="model"
            list="provider-models"
            autocomplete="off"
            spellcheck="false"
            :placeholder="$t('ai_config.model_placeholder')"
          />
          <datalist id="provider-models">
            <option v-for="id in availableModels" :key="id" :value="id" />
          </datalist>
          <p class="text-xs text-muted-foreground mt-1">
            <span v-if="discoveryFailed">{{ $t('ai_config.manual_fallback') }}</span>
            <span v-else-if="availableModels.length">{{ availableModels.length }} {{ $t('ai_config.models') }}</span>
            <span v-else>{{ $t('ai_config.manual_hint') }}</span>
          </p>
        </div>
      </div>
      <DialogFooter class="gap-y-2">
        <Button variant="outline" @click="handleCancel">
          {{ $t('ai_config.cancel') }}
        </Button>
        <Button :disabled="!canSave" @click="handleSave">
          {{ isEditing ? $t('ai_config.save') : $t('ai_config.save_enable') }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
