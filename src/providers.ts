/**
 * The public API speaks OpenAI chat format only. Providers reached through env.AI.run
 * answer in their own formats, so requests and responses are translated here.
 */
import { BadRequest } from "./errors";

export type Json = Record<string, any>;
export type Usage = { prompt_tokens: number; completion_tokens: number; total_tokens: number };

const usage = (prompt = 0, completion = 0): Usage => ({
  prompt_tokens: prompt,
  completion_tokens: completion,
  total_tokens: prompt + completion,
});

function text(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content) && content.every((p) => p?.type === "text")) {
    return content.map((p) => p.text).join("");
  }
  throw new BadRequest("This model accepts text content only through the gateway.");
}

export function buildInput(model: string, body: Json): Json {
  const { model: _model, ...input } = body;

  if (model.startsWith("anthropic/")) {
    if (input.tools) throw new BadRequest("Tool calling is not yet translated for Anthropic models.");
    const messages = input.messages as Json[];
    const system = messages
      .filter((m) => m.role === "system" || m.role === "developer")
      .map((m) => text(m.content))
      .join("\n\n");
    return {
      messages: messages
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({ role: m.role, content: text(m.content) })),
      max_tokens: input.max_completion_tokens ?? input.max_tokens ?? 1024,
      ...(system && { system }),
      ...(input.temperature !== undefined && { temperature: input.temperature }),
      ...(input.top_p !== undefined && { top_p: input.top_p }),
      ...(input.stop !== undefined && { stop_sequences: [input.stop].flat() }),
      ...(input.stream && { stream: true }),
    };
  }

  if (model.startsWith("openai/") && input.max_tokens !== undefined) {
    const { max_tokens, ...rest } = input;
    return { max_completion_tokens: max_tokens, ...rest };
  }
  return input;
}

function finishReason(reason: unknown): string | null {
  if (!reason) return null;
  const value = String(reason).toLowerCase();
  if (value === "max_tokens" || value === "length") return "length";
  if (value === "tool_use" || value === "tool_calls") return "tool_calls";
  return "stop";
}

const geminiText = (result: Json) =>
  result.candidates?.[0]?.content?.parts?.map((p: Json) => p.text ?? "").join("") ?? "";

export function readUsage(result: Json): Usage | null {
  const u = result.usage;
  if (u) return usage(u.prompt_tokens ?? u.input_tokens, u.completion_tokens ?? u.output_tokens);
  const g = result.usageMetadata;
  return g ? usage(g.promptTokenCount, g.candidatesTokenCount) : null;
}

/** Normalises any provider's non-streaming result into a chat.completion object. */
export function toCompletion(model: string, result: Json): Json {
  if (Array.isArray(result.choices)) {
    const { gatewayMetadata: _meta, ...rest } = result;
    return rest;
  }

  let content: string;
  let reason: unknown;
  if (result.type === "message") {
    content = result.content.filter((b: Json) => b.type === "text").map((b: Json) => b.text).join("");
    reason = result.stop_reason;
  } else if (result.candidates) {
    content = geminiText(result);
    reason = result.candidates[0]?.finishReason;
  } else if (typeof result.response === "string") {
    content = result.response;
    reason = "stop";
  } else {
    throw new Error("Unrecognised model response format");
  }

  return {
    id: `chatcmpl-${crypto.randomUUID()}`,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: finishReason(reason) ?? "stop" }],
    usage: readUsage(result) ?? usage(),
  };
}

export type StreamResult = { usage: Usage | null; status: number; error: string | null; ttftMs: number | null; outputChars: number };

/**
 * Re-emits a provider SSE stream as OpenAI chat.completion.chunk events.
 * onDone runs exactly once: on completion, provider error, broken stream or client disconnect.
 */
export function toOpenAIStream(
  model: string,
  source: ReadableStream<Uint8Array>,
  { started, includeUsage }: { started: number; includeUsage: boolean },
  onDone: (result: StreamResult) => void,
): ReadableStream<Uint8Array> {
  const id = `chatcmpl-${crypto.randomUUID()}`;
  const created = Math.floor(Date.now() / 1000);
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const reader = source.getReader();
  let buffer = "";
  let prompt = 0;
  let completion = 0;
  let sawUsage = false;
  let ttftMs: number | null = null;
  let error: string | null = null;
  let done = false;
  let outputChars = 0;

  const finish = (status: number, message = error) => {
    if (done) return;
    done = true;
    onDone({ usage: sawUsage ? usage(prompt, completion) : null, status, error: message, ttftMs, outputChars });
  };

  function convert(event: Json): Json | null {
    const u = event.usage ?? event.message?.usage;
    const g = event.usageMetadata;
    if (u || g) {
      sawUsage = true;
      prompt = u?.prompt_tokens ?? u?.input_tokens ?? g?.promptTokenCount ?? prompt;
      completion = u?.completion_tokens ?? u?.output_tokens ?? g?.candidatesTokenCount ?? completion;
    }
    if (Array.isArray(event.choices)) {
      // The gateway always asks for usage; hide that extra chunk from clients that did not.
      if (!includeUsage && !event.choices.length && event.usage) return null;
      return event;
    }

    let content: string | undefined;
    let reason: unknown;
    if (event.type === "content_block_delta") content = event.delta?.text;
    else if (event.type === "message_delta") reason = event.delta?.stop_reason;
    else if (event.candidates) {
      content = geminiText(event);
      reason = event.candidates[0]?.finishReason;
    } else if (typeof event.response === "string") content = event.response;

    if (!content && !reason) return null;
    return {
      id,
      object: "chat.completion.chunk",
      created,
      model,
      choices: [{ index: 0, delta: content ? { content } : {}, finish_reason: finishReason(reason) }],
    };
  }

  /** Returns the bytes to send for one SSE line, if any. */
  function handle(line: string): Uint8Array | null {
    if (!line.startsWith("data:")) return null;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") return null;
    let event: Json;
    try {
      event = JSON.parse(data);
    } catch {
      return null;
    }
    let out: Json | null;
    if (event.type === "error" || event.error) {
      error = String(event.error?.message ?? "Provider stream error");
      out = { error: event.error };
    } else {
      out = convert(event);
    }
    if (!out) return null;
    outputChars += out.choices?.[0]?.delta?.content?.length ?? 0;
    ttftMs ??= Date.now() - started;
    return encoder.encode(`data: ${JSON.stringify(out)}\n\n`);
  }

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        // Keep reading until something is emitted, otherwise pull is not called again.
        for (;;) {
          const chunk = await reader.read();
          buffer += chunk.done ? decoder.decode() + "\n" : decoder.decode(chunk.value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";
          let sent = false;
          for (const line of lines) {
            const bytes = handle(line);
            if (bytes) {
              controller.enqueue(bytes);
              sent = true;
            }
          }
          if (chunk.done) {
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
            finish(error ? 502 : 200);
            return;
          }
          if (sent) return;
        }
      } catch (cause) {
        finish(502, `Stream failed: ${String(cause)}`);
        controller.error(cause);
      }
    },
    cancel(reason) {
      finish(499, "Client disconnected");
      return reader.cancel(reason);
    },
  });
}
