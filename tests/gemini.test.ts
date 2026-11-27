import { afterEach, describe, expect, it, vi } from 'vitest';
import { askGemini } from '../src/assistant/remote';

const ctx = { bones: ['Head'], duration: 4, legs: 6 };
afterEach(() => vi.unstubAllGlobals());

describe('Gemini client', () => {
  it('reads the JSON commands from the first candidate', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: '{"commands":[{"type":"duration","seconds":6}]}' }] } }],
    })));
    vi.stubGlobal('fetch', fetchMock);
    const out = await askGemini('slow walk', ctx, 'KEY', 'gemini-2.5-flash');
    expect(out).toEqual({ commands: [{ type: 'duration', seconds: 6 }] });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('models/gemini-2.5-flash:generateContent');
    expect(url).not.toContain('KEY');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('KEY');
  });
  it('shows the API error message', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'API key not valid' } }), { status: 400 })));
    await expect(askGemini('x', ctx, 'bad', 'gemini-2.5-flash')).rejects.toThrow('API key not valid');
  });
});
