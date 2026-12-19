import {
  AIProviderError,
  type AIProviderRequest,
  type AIProviderResponse,
} from '../types.ts';
import type { AIProvider } from './ai-provider.ts';

type GroqResponse = {
  choices?: Array<{
    finish_reason?: string;
    message?: { content?: string | null };
  }>;
  error?: { code?: string; type?: string };
};

/** An open-weight model that runs on Groq; the "openai/" prefix is part of its name. */
export const GROQ_DEFAULT_MODEL = 'openai/gpt-oss-120b';
/** gpt-oss-20b would fit too, but it got basic Vietnamese customs wrong. */
export const GROQ_FALLBACK_MODEL = 'qwen/qwen3.8-27b';

export class GroqProvider implements AIProvider {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly fallbackModel: string;

  constructor(
    apiKey: string,
    model = GROQ_DEFAULT_MODEL,
    fallbackModel = GROQ_FALLBACK_MODEL,
  ) {
    this.apiKey = apiKey;
    this.model = model;
    this.fallbackModel = fallbackModel;
  }

  async generate(input: AIProviderRequest): Promise<AIProviderResponse> {
    const deadlineAt = input.deadlineAt ?? Date.now() + 35_000;
    try {
      return await this.generateWithModel(input, this.model, deadlineAt);
    } catch (error) {
      // Groq counts limits per model, so the other one may still have room.
      if (
        !(error instanceof AIProviderError) ||
        error.code === 'configuration' ||
        this.fallbackModel === this.model
      ) {
        throw error;
      }
      console.warn('[ai] Primary Groq model unavailable; using fallback model');
      return this.generateWithModel(input, this.fallbackModel, deadlineAt);
    }
  }

  private async generateWithModel(
    input: AIProviderRequest,
    model: string,
    deadlineAt: number,
  ): Promise<AIProviderResponse> {
    const timeoutMs = Math.min(35_000, deadlineAt - Date.now());
    if (timeoutMs <= 0) throw new AIProviderError('unavailable');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    const messages = [
      { role: 'system', content: input.compactInstruction ?? input.systemInstruction },
      ...input.history.map((message) => ({
        role: message.role,
        content: message.content,
      })),
      { role: 'user', content: input.message },
    ];

    try {
      const response = await fetch(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          body: JSON.stringify({
            model,
            messages,
            temperature: 0.2,
            // Counts against the tokens per minute, reasoning included.
            max_completion_tokens: input.responseMimeType ? 4000 : 1600,
            ...(model.startsWith('openai/gpt-oss')
              ? { reasoning_effort: 'medium' }
              : model.startsWith('qwen/')
                ? { reasoning_effort: 'none' }
                : {}),
            ...(input.responseMimeType
              ? { response_format: { type: 'json_object' } }
              : {}),
          }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as GroqResponse;
      if (!response.ok) {
        console.warn('[ai] Groq generation failed', {
          model,
          status: response.status,
          reason: payload.error?.code || payload.error?.type || 'unknown',
        });
        if (response.status === 401) throw new AIProviderError('configuration');
        // 413: the request alone is over the tokens allowed per minute.
        throw new AIProviderError(
          response.status === 429 || response.status === 413
            ? 'quota'
            : 'unavailable',
        );
      }

      const answer = payload.choices?.[0]?.message?.content?.trim();
      if (answer) return { answer, provider: 'groq' };

      console.warn('[ai] Groq response did not include text', {
        model,
        finishReason: payload.choices?.[0]?.finish_reason || 'unknown',
      });
      throw new AIProviderError('invalid_response');
    } catch (error) {
      if (error instanceof AIProviderError) throw error;
      throw new AIProviderError('unavailable');
    } finally {
      clearTimeout(timeout);
    }
  }
}
