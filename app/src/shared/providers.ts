// Cloud model providers the Settings page offers. All speak the OpenAI chat API, so one address,
// one key and a model name are enough. The suggested models are a starting point: the user can
// type any model the provider serves.

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  textModel: string;
  /** Empty when the provider has no vision model we suggest. */
  visionModel: string;
  /** Where to get a key. */
  keyUrl: string;
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: "dashscope",
    name: "Qwen · 阿里云百炼 DashScope",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    textModel: "qwen-plus",
    visionModel: "qwen-vl-max",
    keyUrl: "https://bailian.console.aliyun.com/",
  },
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    textModel: "deepseek-chat",
    visionModel: "",
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "zhipu",
    name: "GLM · 智谱 BigModel",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    textModel: "glm-4-plus",
    visionModel: "glm-4v-plus",
    keyUrl: "https://open.bigmodel.cn/usercenter/apikeys",
  },
  {
    id: "moonshot",
    name: "Kimi · Moonshot",
    baseUrl: "https://api.moonshot.cn/v1",
    textModel: "moonshot-v1-8k",
    visionModel: "moonshot-v1-8k-vision-preview",
    keyUrl: "https://platform.moonshot.cn/console/api-keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    textModel: "gpt-4o-mini",
    visionModel: "gpt-4o",
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    textModel: "anthropic/claude-sonnet-4.5",
    visionModel: "anthropic/claude-sonnet-4.5",
    keyUrl: "https://openrouter.ai/keys",
  },
  { id: "custom", name: "Other (OpenAI-compatible)", baseUrl: "", textModel: "", visionModel: "", keyUrl: "" },
];

/** Local servers that speak the same API. */
export const LOCAL_SERVERS = [
  { id: "ollama", name: "Ollama", baseUrl: "http://127.0.0.1:11434/v1", example: "qwen2.5:7b" },
  { id: "lmstudio", name: "LM Studio", baseUrl: "http://127.0.0.1:1234/v1", example: "qwen2.5-7b-instruct" },
] as const;

export function providerById(id: string): ProviderPreset {
  return PROVIDERS.find((p) => p.id === id) ?? PROVIDERS[PROVIDERS.length - 1]!;
}
