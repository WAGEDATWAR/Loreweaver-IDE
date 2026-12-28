export type ProviderStatus = 'catalog-live' | 'planned';

export interface ProviderDefinition {
  id: string;
  name: string;
  tagline: string;
  kind: 'openai-compatible' | 'anthropic' | 'local';
  baseUrl: string;
  docsUrl: string;
  keyHint: string;
  status: ProviderStatus;
  capabilities: string[];
  quirks: string[];
  /** Public endpoint that lists models without a key, when one exists. */
  publicCatalogUrl?: string;
}

export const PROVIDERS: ProviderDefinition[] = [
  {
    id: 'anonrouter', name: 'Anonrouter',
    tagline: 'Private routing to 400+ models; per-route privacy labels.',
    kind: 'openai-compatible', baseUrl: 'https://api.anonrouter.ai/v1',
    docsUrl: 'https://docs.anonrouter.ai/quickstart', keyHint: 'ar_… inference key, OpenAI-compatible access enabled',
    status: 'catalog-live',
    capabilities: ['chat', 'streaming', 'tools', 'embeddings', 'responses', 'messages', 'vision', 'web-search tool'],
    quirks: [
      'No automatic retries: a disconnected paid request is never silently resubmitted.',
      'Up to four fallback model ids per request.',
      'Model picker shows per-route privacy labels from the public catalog.',
      'Private-ticket / attestation / E2EE routes are a later privacy tier.',
    ],
    publicCatalogUrl: 'https://control.anonrouter.ai/v1/catalog/models',
  },
  {
    id: 'venice', name: 'Venice',
    tagline: 'Privacy-first inference; OpenAI-compatible with venice_parameters.',
    kind: 'openai-compatible', baseUrl: 'https://api.venice.ai/api/v1',
    docsUrl: 'https://docs.venice.ai/guides/getting-started/openai-migration', keyHint: 'Venice API key (Settings → API)',
    status: 'catalog-live',
    capabilities: ['chat', 'streaming', 'tools', 'embeddings', 'responses', 'image', 'characters'],
    quirks: [
      'Model ids and capabilities are read live from /models (model_spec), never hardcoded.',
      'Trait aliases (default, default_code, …) resolve via /models/traits.',
      'venice_parameters: disable Venice system prompt, web search, character slug, thinking controls.',
      'Ignored parameters are reported back and surfaced as warnings.',
    ],
    publicCatalogUrl: 'https://api.venice.ai/api/v1/models?type=text',
  },
  {
    id: 'openai-compatible', name: 'OpenAI-compatible',
    tagline: 'OpenAI, OpenRouter, LM Studio, Ollama, KoboldCpp, vLLM, …',
    kind: 'openai-compatible', baseUrl: '', docsUrl: '', keyHint: 'Provider API key',
    status: 'planned', capabilities: ['chat', 'streaming', 'tools'], quirks: [],
  },
  {
    id: 'anthropic', name: 'Anthropic',
    tagline: 'Claude via the native Messages API.',
    kind: 'anthropic', baseUrl: 'https://api.anthropic.com', docsUrl: '', keyHint: 'sk-ant-…',
    status: 'planned', capabilities: ['chat', 'streaming', 'tools'], quirks: [],
  },
];

export interface CatalogModel {
  id: string;
  label: string;
  contextTokens?: number;
  privacy?: string;
  callable?: boolean;
}

type FetchJson = (url: string) => Promise<unknown>;

function rec(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}
function str(v: unknown): string { return typeof v === 'string' ? v : ''; }
function num(v: unknown): number | undefined { return typeof v === 'number' && Number.isFinite(v) ? v : undefined; }

export function parseVeniceCatalog(payload: unknown): CatalogModel[] {
  const data = rec(payload)['data'];
  if (!Array.isArray(data)) return [];
  return data.flatMap((item) => {
    const m = rec(item); const id = str(m['id']);
    if (!id) return [];
    const spec = rec(m['model_spec']);
    return [{ id, label: str(spec['name']) || id,
      contextTokens: num(spec['availableContextTokens']) ?? num(m['context_length']) }];
  });
}

export function parseAnonrouterCatalog(payload: unknown): CatalogModel[] {
  const root = rec(payload);
  const list = Array.isArray(root['models']) ? root['models'] : Array.isArray(root['data']) ? root['data'] : [];
  return list.flatMap((item) => {
    const m = rec(item);
    const id = str(m['id']) || str(m['modelId']) || str(m['model_id']) || str(m['name']);
    if (!id) return [];
    const privacy = str(m['privacyLevel']) || str(m['privacy']) || str(rec(m['privacy'])['label']) || str(m['privacyLabel']);
    const callable = typeof m['callable'] === 'boolean' ? m['callable']
      : typeof m['availability'] === 'string' ? m['availability'] === 'available' : undefined;
    return [{ id, label: str(m['displayName']) || str(m['label']) || id,
      contextTokens: num(m['contextTokens']) ?? num(m['contextLength']) ?? num(m['context_length']),
      ...(privacy ? { privacy } : {}),
      ...(callable !== undefined ? { callable } : {}) }];
  });
}

export async function fetchCatalog(provider: ProviderDefinition, fetchJson: FetchJson): Promise<CatalogModel[]> {
  if (!provider.publicCatalogUrl) throw new Error(`${provider.name} has no public catalog endpoint.`);
  const payload = await fetchJson(provider.publicCatalogUrl);
  const models = provider.id === 'venice' ? parseVeniceCatalog(payload) : parseAnonrouterCatalog(payload);
  if (models.length === 0) throw new Error(`${provider.name} catalog returned no models.`);
  return models.sort((a, b) => a.id.localeCompare(b.id));
}
