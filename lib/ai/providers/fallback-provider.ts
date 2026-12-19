import { AIProviderError, type AIProviderRequest, type AIProviderResponse } from '../types';
import type { AIProvider } from './ai-provider';

export class FallbackProvider implements AIProvider {
  constructor(
    private readonly primary: AIProvider,
    private readonly fallback: AIProvider,
    /** Part of the remaining time the primary may use. */
    private readonly primaryShare = 1,
  ) {}

  async generate(input: AIProviderRequest): Promise<AIProviderResponse> {
    try {
      const now = Date.now();
      return await this.primary.generate(
        input.deadlineAt === undefined
          ? input
          : { ...input, deadlineAt: now + (input.deadlineAt - now) * this.primaryShare },
      );
    } catch (error) {
      if (
        !(error instanceof AIProviderError) ||
        !['configuration', 'quota', 'unavailable'].includes(error.code)
      ) {
        throw error;
      }
      console.warn('[ai] Primary provider unavailable; switching provider');
      return this.fallback.generate(input);
    }
  }
}
