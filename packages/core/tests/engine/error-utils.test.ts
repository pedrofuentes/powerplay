import { describe, it, expect } from "vitest";
import {
  extractErrorMessage,
  extractStatusCode,
  extractTokenLimit,
  extractRetryAfter,
  handleProviderApiError,
} from "../../src/engine/providers/error-utils.js";
import {
  ModelTokenLimitError,
  ProviderError,
  ProviderAuthError,
  ProviderRateLimitError,
} from "../../src/errors.js";

describe("extractErrorMessage", () => {
  it("extracts message from Error instances", () => {
    expect(extractErrorMessage(new Error("test error"))).toBe("test error");
  });

  it("converts non-Error values to string", () => {
    expect(extractErrorMessage("string error")).toBe("string error");
    expect(extractErrorMessage(42)).toBe("42");
    expect(extractErrorMessage(null)).toBe("null");
    expect(extractErrorMessage(undefined)).toBe("undefined");
  });
});

describe("extractStatusCode", () => {
  it("extracts status from error-like objects", () => {
    const err = Object.assign(new Error("fail"), { status: 429 });
    expect(extractStatusCode(err)).toBe(429);
  });

  it("returns undefined when no status property", () => {
    expect(extractStatusCode(new Error("fail"))).toBeUndefined();
  });

  it("returns undefined for non-objects", () => {
    expect(extractStatusCode("string")).toBeUndefined();
    expect(extractStatusCode(null)).toBeUndefined();
  });
});

describe("extractTokenLimit", () => {
  it("extracts token count from message", () => {
    expect(extractTokenLimit("Max size: 8000 tokens")).toBe(8000);
  });

  it("handles comma-separated numbers", () => {
    expect(extractTokenLimit("limit is 200,000 tokens")).toBe(200000);
  });

  it("returns undefined when no token pattern found", () => {
    expect(extractTokenLimit("some other error")).toBeUndefined();
  });

  it("is case insensitive", () => {
    expect(extractTokenLimit("Max 4096 Tokens")).toBe(4096);
  });
});

describe("extractRetryAfter", () => {
  it("extracts retry delay from message", () => {
    expect(extractRetryAfter("retry after 30 seconds")).toBe(30000);
  });

  it("returns undefined when no retry pattern found", () => {
    expect(extractRetryAfter("some other error")).toBeUndefined();
  });
});

describe("handleProviderApiError", () => {
  const model = "test-model";
  const provider = "test-provider";

  it("throws ModelTokenLimitError for status 413", () => {
    const err = Object.assign(new Error("Request too large"), { status: 413 });
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ModelTokenLimitError);
  });

  it("throws ModelTokenLimitError when message contains '413'", () => {
    const err = new Error("HTTP 413: body too large");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ModelTokenLimitError);
  });

  it("throws ModelTokenLimitError when message contains 'too large'", () => {
    const err = new Error("Request body too large for this model");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ModelTokenLimitError);
  });

  it("includes maxTokens in ModelTokenLimitError when present in message", () => {
    const err = new Error("Request too large — Max size: 8000 tokens exceeded");
    try {
      handleProviderApiError(err, model, provider);
    } catch (e) {
      expect(e).toBeInstanceOf(ModelTokenLimitError);
      expect((e as ModelTokenLimitError).maxTokens).toBe(8000);
    }
  });

  it("passes suggestions to ModelTokenLimitError", () => {
    const err = Object.assign(new Error("too large"), { status: 413 });
    try {
      handleProviderApiError(err, model, provider, { suggestions: ["model-a", "model-b"] });
    } catch (e) {
      expect(e).toBeInstanceOf(ModelTokenLimitError);
      expect((e as ModelTokenLimitError).suggestions).toEqual(["model-a", "model-b"]);
    }
  });

  it("throws ProviderRateLimitError for status 429", () => {
    const err = Object.assign(new Error("rate limit exceeded"), { status: 429 });
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderRateLimitError);
  });

  it("throws ProviderRateLimitError when message contains '429'", () => {
    const err = new Error("HTTP 429 Too Many Requests");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderRateLimitError);
  });

  it("throws ProviderRateLimitError when message mentions rate limit", () => {
    const err = new Error("Rate limit exceeded, try again later");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderRateLimitError);
  });

  it("extracts retryAfterMs from rate limit message", () => {
    const err = new Error("rate limit exceeded, retry after 30 seconds");
    try {
      handleProviderApiError(err, model, provider);
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderRateLimitError);
      expect((e as ProviderRateLimitError).retryAfterMs).toBe(30000);
    }
  });

  it("throws ProviderAuthError for status 401", () => {
    const err = Object.assign(new Error("auth failed"), { status: 401 });
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderAuthError);
  });

  it("throws ProviderAuthError for status 403", () => {
    const err = Object.assign(new Error("forbidden"), { status: 403 });
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderAuthError);
  });

  it("throws ProviderAuthError when message contains 'Unauthorized'", () => {
    const err = new Error("Unauthorized access");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderAuthError);
  });

  it("throws ProviderAuthError when message contains 'Forbidden'", () => {
    const err = new Error("Forbidden resource");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderAuthError);
  });

  it("throws ProviderAuthError when message contains 'authentication'", () => {
    const err = new Error("authentication required");
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderAuthError);
  });

  it("calls onAuth callback for auth errors", () => {
    const err = Object.assign(new Error("auth failed"), { status: 401 });
    let called = false;
    try {
      handleProviderApiError(err, model, provider, {
        onAuth: () => {
          called = true;
        },
      });
    } catch {
      // expected
    }
    expect(called).toBe(true);
  });

  it("uses custom authMessage when provided", () => {
    const err = Object.assign(new Error("auth failed"), { status: 401 });
    try {
      handleProviderApiError(err, model, provider, { authMessage: "Custom auth message" });
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderAuthError);
      expect((e as ProviderAuthError).message).toContain("Custom auth message");
    }
  });

  it("throws ProviderError for other status codes", () => {
    const err = Object.assign(new Error("Internal server error"), { status: 500 });
    expect(() => handleProviderApiError(err, model, provider)).toThrow(ProviderError);
  });

  it("includes status code in ProviderError message", () => {
    const err = Object.assign(new Error("Bad gateway"), { status: 502 });
    try {
      handleProviderApiError(err, model, provider);
    } catch (e) {
      expect(e).toBeInstanceOf(ProviderError);
      expect((e as ProviderError).message).toContain("(502)");
    }
  });

  it("handles non-Error values", () => {
    expect(() => handleProviderApiError("string error", model, provider)).toThrow(ProviderError);
  });
});
