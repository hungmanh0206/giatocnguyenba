import 'server-only';

import { AIProviderError, type AIModelPreference } from '../types';
import type { AIProvider } from './ai-provider';
import { FallbackProvider } from './fallback-provider';
import { GeminiProvider } from './gemini-provider';
import { GroqProvider } from './groq-provider';
import { MockProvider } from './mock-provider';

function createGeminiProvider() {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;

  const model =
    process.env.GEMINI_MODEL?.trim() ||
    process.env.AI_MODEL?.trim() ||
    'gemini-3.8-flash';
  const fallbackModel =
    process.env.AI_FALLBACK_MODEL?.trim() || 'gemini-3.6-flash';
  return new GeminiProvider(apiKey, model, fallbackModel);
}

export function hasGeminiProvider() {
  return Boolean(process.env.GEMINI_API_KEY?.trim());
}

export function hasGroqProvider() {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function createGroqProvider() {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  return new GroqProvider(apiKey, process.env.GROQ_MODEL?.trim() || undefined);
}

/** Groq answers in about a second, so it goes first unless told otherwise. */
export function preferredProvider() {
  return (
    process.env.AI_PROVIDER?.trim().toLocaleLowerCase() ||
    (hasGroqProvider() ? 'groq' : hasGeminiProvider() ? 'gemini' : 'mock')
  );
}

export function getAIProvider(
  preference: AIModelPreference = 'auto',
): AIProvider {
  const provider = preferredProvider();
  if (provider === 'mock') return new MockProvider();
  if (provider !== 'gemini' && provider !== 'groq')
    throw new AIProviderError('configuration');

  const gemini = createGeminiProvider();
  const groq = createGroqProvider();

  if (preference === 'gemini') {
    if (!gemini) throw new AIProviderError('configuration');
    return gemini;
  }
  if (preference === 'groq') {
    if (!groq) throw new AIProviderError('configuration');
    return groq;
  }

  const primary = provider === 'groq' ? groq : gemini;
  const fallback = provider === 'groq' ? gemini : groq;
  const localFallback = new MockProvider();
  if (primary && fallback)
    return new FallbackProvider(
      new FallbackProvider(primary, fallback, 0.6),
      localFallback,
    );
  if (primary) return new FallbackProvider(primary, localFallback);
  if (fallback) return new FallbackProvider(fallback, localFallback);
  return localFallback;
}
