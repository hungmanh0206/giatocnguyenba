import { NextResponse } from 'next/server';
import { buildAIContext } from '@/lib/ai/context';
import { buildGeneralContext } from '@/lib/ai/context/build-general-context';
import { createAIAgentToolRegistry } from '@/lib/ai/agent/tool-registry';
import { loadFamilyMembers } from '@/lib/ai/context/load-family-members';
import { getAIProvider, hasGeminiProvider, hasGroqProvider, preferredProvider } from '@/lib/ai/providers';
import { MockProvider, structuredCalendarAnswer, structuredGenealogyAnswer } from '@/lib/ai/providers/mock-provider';
import { withinAIRateLimit } from '@/lib/ai/rate-limit';
import { buildCompactPrompt, buildSystemPrompt } from '@/lib/ai/system-prompt';
import { AIProviderError, type AIChatResponse } from '@/lib/ai/types';
import { parseAIChatRequest } from '@/lib/ai/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const responseDeadlineMs = 28_000;
/** Leaves time for another provider when the tool-calling model is slow. */
const agentDeadlineMs = 8_000;

function jsonError(message: string, status: number) {
  return NextResponse.json(
    { error: message },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}

function asksForAppGuidance(message: string) {
  return /cách dùng|hướng dẫn|làm sao (?:xem|dùng|mở)|mở (?:cây )?gia phả|dùng (?:cây )?gia phả/i.test(
    message,
  );
}

/** A generic help text is no answer, so say that the service is busy instead. */
function busyAnswer(
  context: Awaited<ReturnType<typeof buildAIContext>>,
  answer: string,
) {
  if (context.genealogy?.people.length || context.genealogy?.matches?.length || context.calendar) {
    return answer;
  }
  if (!hasGeminiProvider() && !hasGroqProvider()) return answer;
  return 'Dịch vụ AI đang quá tải nên mình chưa trả lời được câu này. Bạn thử lại sau ít phút nhé. Trong lúc chờ, các câu hỏi về cách xưng hô, cha mẹ, con cái, anh chị em, ngày giỗ và lịch âm vẫn được trả lời ngay từ dữ liệu gia phả.';
}

function logGenealogyResolution(
  context: Awaited<ReturnType<typeof buildAIContext>>,
) {
  if (process.env.NODE_ENV !== 'development' || !context.genealogy) return;
  const relationship = context.genealogy.relationship;
  console.info('[GenealogyAI]', {
    intent: relationship ? 'GET_RELATIONSHIP' : 'LOOKUP_GENEALOGY',
    people: context.genealogy.people.map((person) => person.person.id),
    ambiguities: context.genealogy.ambiguities?.map((item) =>
      item.candidates.map((person) => person.id),
    ),
    relationship: relationship?.relationshipCode,
    status: relationship?.status,
    path: relationship?.path.map(
      (step) => `${step.fromId}:${step.relation}:${step.toId}`,
    ),
  });
}

function contextUsed(
  parsed: ReturnType<typeof parseAIChatRequest> & {},
  context: Awaited<ReturnType<typeof buildAIContext>>,
) {
  const resolvedPersonIds = [
    ...new Set([
      ...(context.genealogy?.people.map((person) => person.person.id) || []),
      ...(context.genealogy?.referencePeople?.map(
        (person) => person.person.id,
      ) || []),
    ]),
  ].slice(0, 3);
  return {
    ...(parsed.context.personId ? { personId: parsed.context.personId } : {}),
    ...(resolvedPersonIds.length ? { resolvedPersonIds } : {}),
    ...(parsed.context.selectedDate
      ? { selectedDate: parsed.context.selectedDate }
      : {}),
    ...(parsed.context.activity ? { activity: parsed.context.activity } : {}),
  };
}

function logAgentRun({
  conversationId,
  context,
  toolCalls,
  toolResults,
  startedAt,
  model,
}: {
  conversationId?: string;
  context: Awaited<ReturnType<typeof buildAIContext>>;
  toolCalls: string[];
  toolResults: string[];
  startedAt: number;
  model: string;
}) {
  if (process.env.NODE_ENV !== 'development') return;
  const relationship = context.genealogy?.relationship;
  console.info('[GenealogyAIAgent]', {
    conversationId: conversationId || 'anonymous',
    intent: context.genealogy
      ? 'GENEALOGY'
      : context.calendar
        ? 'CALENDAR'
        : 'GENERAL',
    resolvedPeople:
      context.genealogy?.people.map((person) => person.person.id) || [],
    toolCalls,
    toolResults,
    relationship: relationship?.relationshipCode,
    path: relationship?.path.map(
      (step) => `${step.fromId}:${step.relation}:${step.toId}`,
    ),
    latencyMs: Date.now() - startedAt,
    model,
  });
}

export async function POST(request: Request) {
  if (!withinAIRateLimit(request)) {
    return jsonError(
      'Trợ lý AI đang nhận nhiều yêu cầu. Vui lòng thử lại sau ít phút.',
      429,
    );
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return jsonError('Yêu cầu không hợp lệ.', 400);
  }

  const parsed = parseAIChatRequest(payload);
  if (!parsed)
    return jsonError('Nội dung hỏi hoặc ngữ cảnh không hợp lệ.', 400);

  if (asksForAppGuidance(parsed.message)) {
    const context = {
      mode: parsed.mode,
      source: parsed.context.source || 'global',
      appFeatures: buildGeneralContext().appFeatures,
      warnings: [],
    };
    const result = await new MockProvider().generate({
      message: parsed.message,
      history: parsed.history,
      context,
      systemInstruction: buildSystemPrompt(context),
      deadlineAt: Date.now() + responseDeadlineMs,
    });
    return NextResponse.json(
      {
        answer: result.answer,
        provider: result.provider,
        contextUsed: contextUsed(parsed, context),
      } satisfies AIChatResponse,
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }

  try {
    const startedAt = Date.now();
    const deadlineAt = startedAt + responseDeadlineMs;
    const context = await buildAIContext(parsed);
    logGenealogyResolution(context);
    const localRequest = {
      message: parsed.message,
      history: parsed.history,
      context,
      systemInstruction: buildSystemPrompt(context),
      compactInstruction: buildCompactPrompt(context),
      deadlineAt,
    };
    const localAnswer =
      structuredGenealogyAnswer(localRequest) || structuredCalendarAnswer(localRequest);

    // Relationship Engine answers are quicker and more dependable than a
    // remote model when the requested fact is already confirmed locally.
    if (localAnswer) {
      return NextResponse.json(
        {
          answer: localAnswer,
          provider: 'mock',
          contextUsed: contextUsed(parsed, context),
          ...(context.warnings.length ? { warnings: context.warnings } : {}),
        } satisfies AIChatResponse,
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    // A factual request gets a tool-calling loop first. The prompt only contains
    // a minimal resolved context; the registry supplies every further fact on
    // demand. Groq's token allowance has no room for that loop, so it answers
    // once from the compact facts.
    if (context.genealogy || context.calendar) {
      const agents = [
        ...(hasGroqProvider() ? (['groq'] as const) : []),
        ...(hasGeminiProvider() ? (['gemini'] as const) : []),
      ];
      if (preferredProvider() === 'gemini') agents.reverse();
      let incomplete: AIChatResponse | null = null;
      const members = agents.length ? await loadFamilyMembers() : [];
      for (const [index, agent] of agents.entries()) {
        const registry = createAIAgentToolRegistry(members);
        const trace = (failure?: string) => {
          const { calls, summaries } = registry.getTrace();
          logAgentRun({
            conversationId: parsed.conversationId,
            context,
            toolCalls: calls,
            toolResults: failure ? [...summaries, `fallback:${failure}`] : summaries,
            startedAt,
            model: agent,
          });
        };
        try {
          const result = await getAIProvider(agent).generate({
            ...localRequest,
            // Only the last provider may use all the time that is left.
            deadlineAt:
              index < agents.length - 1 ? startedAt + agentDeadlineMs : deadlineAt,
            ...(agent === 'gemini' ? { agentTools: registry } : {}),
          });
          trace();
          const answer: AIChatResponse = {
            answer: result.answer,
            provider: result.provider,
            contextUsed: contextUsed(parsed, context),
            ...(context.warnings.length ? { warnings: context.warnings } : {}),
          };
          // Groq only sees a summary; Gemini can look the missing fact up.
          if (
            agent === 'groq' &&
            index < agents.length - 1 &&
            /chưa có dữ liệu/i.test(result.answer)
          ) {
            incomplete = answer;
            continue;
          }
          return NextResponse.json(answer, {
            headers: { 'Cache-Control': 'no-store' },
          });
        } catch (agentError) {
          trace(agentError instanceof AIProviderError ? agentError.code : 'unavailable');
        }
      }
      if (incomplete) {
        return NextResponse.json(incomplete, {
          headers: { 'Cache-Control': 'no-store' },
        });
      }
    }

    // Every configured model has already been tried for a factual request.
    const result = await (context.genealogy || context.calendar
      ? new MockProvider()
      : getAIProvider()
    ).generate(localRequest);
    const response: AIChatResponse = {
      answer:
        result.provider === 'mock' ? busyAnswer(context, result.answer) : result.answer,
      provider: result.provider,
      contextUsed: contextUsed(parsed, context),
      ...(context.warnings.length ? { warnings: context.warnings } : {}),
    };
    return NextResponse.json(response, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('[ai] Falling back to the local assistant response', {
      reason: error instanceof AIProviderError ? error.code : 'unexpected',
    });
    const context = {
      mode: parsed.mode,
      source: parsed.context.source || 'global',
      appFeatures: buildGeneralContext().appFeatures,
      warnings: [],
    };
    const result = await new MockProvider().generate({
      message: parsed.message,
      history: parsed.history,
      context,
      systemInstruction: buildSystemPrompt(context),
    });
    return NextResponse.json(
      {
        answer: busyAnswer(context, result.answer),
        provider: result.provider,
        contextUsed: contextUsed(parsed, context),
        warnings: ['Dịch vụ AI đang chậm; câu trả lời này dùng dữ liệu dự phòng của hệ thống.'],
      } satisfies AIChatResponse,
      { headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
