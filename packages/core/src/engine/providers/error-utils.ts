import {
  ModelTokenLimitError,
  ProviderError,
  ProviderAuthError,
  ProviderRateLimitError,
} from "../../errors.js";

/**
 * Extract error message from an unknown error value.
 */
export function extractErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Extract HTTP status code from an error object (if present).
 */
export function extractStatusCode(err: unknown): number | undefined {
  return (err as { status?: number })?.status;
}

/**
 * Extract token limit from an error message (e.g., "Max size: 8000 tokens").
 */
export function extractTokenLimit(message: string): number | undefined {
  const match = message.match(/(\d[\d,]*)\s*tokens?/i);
  return match ? parseInt(match[1].replace(/,/g, ""), 10) : undefined;
}

/**
 * Extract retry-after delay from an error message.
 */
export function extractRetryAfter(message: string): number | undefined {
  const match = message.match(/retry.+?(\d+)/i);
  return match ? parseInt(match[1], 10) * 1000 : undefined;
}

/**
 * Standard API error handler for all providers.
 * Converts raw errors into typed Powerplay errors.
 */
export function handleProviderApiError(
  err: unknown,
  model: string,
  providerName: string,
  options?: {
    suggestions?: string[];
    onAuth?: () => void;
    authMessage?: string;
  },
): never {
  const message = extractErrorMessage(err);
  const statusCode = extractStatusCode(err);

  // 413: Request body too large (token limit exceeded)
  if (
    statusCode === 413 ||
    message.includes("413") ||
    message.toLowerCase().includes("too large")
  ) {
    const maxTokens = extractTokenLimit(message);
    throw new ModelTokenLimitError(model, providerName, {
      maxTokens,
      suggestions: options?.suggestions,
    });
  }

  // 429: Rate limit
  if (
    statusCode === 429 ||
    message.includes("429") ||
    message.toLowerCase().includes("rate limit")
  ) {
    const retryAfterMs = extractRetryAfter(message);
    throw new ProviderRateLimitError(providerName, retryAfterMs);
  }

  // 401/403: Authentication error
  if (
    statusCode === 401 ||
    statusCode === 403 ||
    message.includes("Unauthorized") ||
    message.includes("Forbidden") ||
    message.toLowerCase().includes("authentication")
  ) {
    options?.onAuth?.();
    throw new ProviderAuthError(
      providerName,
      options?.authMessage ?? `Authentication failed for ${providerName}: ${message}`,
    );
  }

  // Wrap all other errors in ProviderError for consistent handling
  throw new ProviderError(
    providerName,
    `${providerName} API error${statusCode ? ` (${statusCode})` : ""}: ${message}`,
  );
}
