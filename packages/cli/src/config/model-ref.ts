/** A model reference in `provider/model` form. */
export interface ModelRef {
  provider: string;
  model: string;
}

const PROVIDER_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;

/**
 * Parses a `provider/model` reference. The provider is the part before the
 * first slash, so model identifiers may themselves contain slashes
 * (`openrouter/anthropic/claude-sonnet-5.5`).
 */
export function parseModelRef(reference: string): ModelRef | undefined {
  const trimmed = reference.trim();
  const separator = trimmed.indexOf("/");
  if (separator <= 0) return undefined;
  const provider = trimmed.slice(0, separator);
  const model = trimmed.slice(separator + 1).trim();
  if (!PROVIDER_ID.test(provider)) return undefined;
  if (model.length === 0) return undefined;
  return { provider, model };
}

export function formatModelRef(reference: ModelRef): string {
  return `${reference.provider}/${reference.model}`;
}
