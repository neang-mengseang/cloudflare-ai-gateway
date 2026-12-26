/**
 * Maps a model ID to the company that makes the model. Logos come from @lobehub/icons-static-svg
 * (MIT). They are their owners' trademarks and are used only to identify the models.
 */
import anthropic from "@lobehub/icons-static-svg/icons/claude-color.svg";
import baai from "@lobehub/icons-static-svg/icons/baai.svg";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek-color.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import google from "@lobehub/icons-static-svg/icons/google-color.svg";
import ibm from "@lobehub/icons-static-svg/icons/ibm.svg";
import meta from "@lobehub/icons-static-svg/icons/meta-color.svg";
import mistral from "@lobehub/icons-static-svg/icons/mistral-color.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import qwen from "@lobehub/icons-static-svg/icons/qwen-color.svg";
import zai from "@lobehub/icons-static-svg/icons/zai.svg";
import { Boxes } from "lucide-react";

export type Provider = { name: string; logo?: string };

const PROVIDERS: [RegExp, Provider][] = [
  [/claude|^anthropic\//, { name: "Anthropic", logo: anthropic }],
  [/gemini/, { name: "Gemini", logo: gemini }],
  [/gemma|^google\/|^@cf\/google\//, { name: "Google", logo: google }],
  [/^openai\/|\/openai\/|gpt-/, { name: "OpenAI", logo: openai }],
  [/zai-org|glm/, { name: "Z.ai", logo: zai }],
  [/baai|bge/, { name: "BAAI", logo: baai }],
  [/llama|^@cf\/meta/, { name: "Meta", logo: meta }],
  [/mistral/, { name: "Mistral", logo: mistral }],
  [/qwen/, { name: "Qwen", logo: qwen }],
  [/deepseek/, { name: "DeepSeek", logo: deepseek }],
  [/granite|ibm/, { name: "IBM", logo: ibm }],
];

export const providerOf = (model: string): Provider =>
  PROVIDERS.find(([pattern]) => pattern.test(model))?.[1] ?? { name: "Other" };

export const hostOf = (model: string) => (model.startsWith("@cf/") ? "Workers AI" : "AI Gateway");

export function Logo({ model, size = 28 }: { model: string; size?: number }) {
  const provider = providerOf(model);
  return (
    // Always a white tile, so black logos stay visible in dark mode.
    <span title={provider.name} style={{ width: size, height: size }}
      className="inline-grid shrink-0 place-items-center rounded-md border border-line bg-white text-slate-500">
      {provider.logo
        ? <img src={provider.logo} alt={provider.name} style={{ width: size * 0.64, height: size * 0.64 }} />
        : <Boxes size={size * 0.6} aria-label="Unknown provider" />}
    </span>
  );
}

export function ModelName({ model }: { model: string }) {
  if (model.startsWith("(")) return <span className="text-muted">{model === "(not read)" ? "Rate limited before reading" : "Invalid request"}</span>;
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      <Logo model={model} />
      <span className="min-w-0">
        <span className="block truncate font-mono text-xs">{model.split("/").at(-1)}</span>
        <span className="block text-xs text-muted">{providerOf(model).name} on {hostOf(model)}</span>
      </span>
    </span>
  );
}
