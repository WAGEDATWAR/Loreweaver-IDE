import { describe, expect, it } from 'vitest';
import { PROVIDERS, fetchCatalog, parseAnonrouterCatalog, parseVeniceCatalog } from './providers';

describe('provider registry', () => {
  it('lists Anonrouter and Venice first, as native providers', () => {
    expect(PROVIDERS[0]?.id).toBe('anonrouter');
    expect(PROVIDERS[1]?.id).toBe('venice');
    expect(PROVIDERS[0]?.baseUrl).toBe('https://api.anonrouter.ai/v1');
    expect(PROVIDERS[1]?.baseUrl).toBe('https://api.venice.ai/api/v1');
  });
  it('parses Venice /models payload with model_spec', () => {
    const models = parseVeniceCatalog({ data: [
      { id: 'venice-uncensored-1-2', model_spec: { name: 'Venice Uncensored', availableContextTokens: 128000 } },
      { id: 'zai-org-glm-5', model_spec: {} },
    ] });
    expect(models).toHaveLength(2);
    expect(models[0]?.contextTokens).toBe(128000);
  });
  it('parses Anonrouter catalog with privacy labels', () => {
    const models = parseAnonrouterCatalog({ models: [
      { id: 'deepseek/deepseek-v4.1-flash-uncensored', availability: 'available', privacyLevel: 'confidential', contextTokens: 262144, displayName: 'DeepSeek Flash Uncensored' },
    ] });
    expect(models[0]?.privacy).toBe('confidential');
    expect(models[0]?.callable).toBe(true);
  });
  it('fetchCatalog uses the public endpoint and sorts', async () => {
    const venice = PROVIDERS[1]!;
    const models = await fetchCatalog(venice, async (url) => {
      expect(url).toContain('api.venice.ai');
      return { data: [{ id: 'b-model' }, { id: 'a-model' }] };
    });
    expect(models.map((m) => m.id)).toEqual(['a-model', 'b-model']);
  });
});
