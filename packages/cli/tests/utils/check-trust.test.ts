import { describe, it, expect, beforeEach, vi } from "vitest";

const mockQuestion = vi.fn();
const mockClose = vi.fn();

vi.mock("node:readline/promises", () => ({
  createInterface: vi.fn(() => ({
    question: mockQuestion,
    close: mockClose,
  })),
}));

vi.mock("../../src/utils/config.js", () => ({
  isDirectoryTrusted: vi.fn(() => false),
  getDirectoryTrustInfo: vi.fn(() => ({ trusted: false, mode: null, reason: null })),
  trustDirectory: vi.fn(),
  wouldTrustHomeDirectory: vi.fn(() => false),
}));

vi.mock("@powerplay/core", () => ({
  detectProjectRoot: vi.fn(() => null),
}));

vi.mock("../../src/utils/output.js", () => ({
  warn: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  dim: vi.fn(),
}));

import { checkDirectoryTrust, addSessionTrust, clearSessionTrust } from "../../src/utils/trust.js";
import {
  isDirectoryTrusted,
  getDirectoryTrustInfo,
  trustDirectory,
} from "../../src/utils/config.js";
import { success, dim } from "../../src/utils/output.js";

describe("trust utility (checkDirectoryTrust / session trust)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearSessionTrust();
  });

  describe("addSessionTrust / clearSessionTrust", () => {
    it("should make checkDirectoryTrust return trusted with full mode for an added directory", async () => {
      addSessionTrust("/some/dir");
      const result = await checkDirectoryTrust("/some/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      // Should not prompt user or check permanent trust beyond initial call
      expect(mockQuestion).not.toHaveBeenCalled();
    });

    it("should support adding session trust with read-only mode", async () => {
      addSessionTrust("/some/dir", "read-only");
      const result = await checkDirectoryTrust("/some/dir");

      expect(result).toEqual({ trusted: true, mode: "read-only" });
      expect(mockQuestion).not.toHaveBeenCalled();
    });

    it("should not trust a different directory than the one added", async () => {
      addSessionTrust("/some/dir");
      mockQuestion.mockResolvedValueOnce("n");

      const result = await checkDirectoryTrust("/other/dir");

      expect(result).toEqual({ trusted: false, mode: null });
      expect(mockQuestion).toHaveBeenCalled();
    });

    it("should clear session trust so directory is no longer trusted", async () => {
      addSessionTrust("/some/dir");
      clearSessionTrust();
      mockQuestion.mockResolvedValueOnce("n");

      const result = await checkDirectoryTrust("/some/dir");

      expect(result).toEqual({ trusted: false, mode: null });
      expect(mockQuestion).toHaveBeenCalled();
    });
  });

  describe("checkDirectoryTrust", () => {
    it("should return trusted with stored mode when isDirectoryTrusted returns true", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValueOnce(true);
      vi.mocked(getDirectoryTrustInfo).mockReturnValueOnce({
        trusted: true,
        mode: "full",
        reason: "trusted-dir",
      });

      const result = await checkDirectoryTrust("/trusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(mockQuestion).not.toHaveBeenCalled();
    });

    it("should return read-only mode when directory is trusted as read-only", async () => {
      vi.mocked(isDirectoryTrusted).mockReturnValueOnce(true);
      vi.mocked(getDirectoryTrustInfo).mockReturnValueOnce({
        trusted: true,
        mode: "read-only",
        reason: "trusted-dir",
      });

      const result = await checkDirectoryTrust("/readonly/dir");

      expect(result).toEqual({ trusted: true, mode: "read-only" });
      expect(mockQuestion).not.toHaveBeenCalled();
    });

    it("should return trusted immediately if directory was added via addSessionTrust", async () => {
      addSessionTrust("/session/dir");

      const result = await checkDirectoryTrust("/session/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(mockQuestion).not.toHaveBeenCalled();
    });

    it("should prompt user with read-only option when directory is not trusted", async () => {
      mockQuestion.mockResolvedValueOnce("n");

      await checkDirectoryTrust("/untrusted/dir");

      expect(mockQuestion).toHaveBeenCalledWith(
        "Trust this directory? [y]es / [a]lways / [r]ead-only / [n]o: ",
      );
    });

    it('should add full session trust when user answers "y"', async () => {
      mockQuestion.mockResolvedValueOnce("y");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(trustDirectory).not.toHaveBeenCalled();

      // Verify it's now session-trusted (no prompt on second call)
      const secondResult = await checkDirectoryTrust("/untrusted/dir");
      expect(secondResult).toEqual({ trusted: true, mode: "full" });
      expect(mockQuestion).toHaveBeenCalledTimes(1);
    });

    it('should add full session trust when user answers "yes"', async () => {
      mockQuestion.mockResolvedValueOnce("yes");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(trustDirectory).not.toHaveBeenCalled();

      // Verify session trust persists
      const secondResult = await checkDirectoryTrust("/untrusted/dir");
      expect(secondResult).toEqual({ trusted: true, mode: "full" });
      expect(mockQuestion).toHaveBeenCalledTimes(1);
    });

    it('should call trustDirectory permanently when user answers "a"', async () => {
      mockQuestion.mockResolvedValueOnce("a");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(trustDirectory).toHaveBeenCalledWith("/untrusted/dir");
      expect(success).toHaveBeenCalledWith("Trusted: /untrusted/dir");
    });

    it('should call trustDirectory permanently when user answers "always"', async () => {
      mockQuestion.mockResolvedValueOnce("always");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(trustDirectory).toHaveBeenCalledWith("/untrusted/dir");
      expect(success).toHaveBeenCalledWith("Trusted: /untrusted/dir");
    });

    it('should add read-only session trust when user answers "r"', async () => {
      mockQuestion.mockResolvedValueOnce("r");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "read-only" });
      expect(trustDirectory).not.toHaveBeenCalled();
      expect(dim).toHaveBeenCalledWith("Agents can read files but cannot write or run commands.");

      // Verify session trust persists with read-only mode
      const secondResult = await checkDirectoryTrust("/untrusted/dir");
      expect(secondResult).toEqual({ trusted: true, mode: "read-only" });
      expect(mockQuestion).toHaveBeenCalledTimes(1);
    });

    it('should add read-only session trust when user answers "read-only"', async () => {
      mockQuestion.mockResolvedValueOnce("read-only");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "read-only" });
    });

    it('should add read-only session trust when user answers "readonly"', async () => {
      mockQuestion.mockResolvedValueOnce("readonly");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "read-only" });
    });

    it('should return untrusted when user answers "n"', async () => {
      mockQuestion.mockResolvedValueOnce("n");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: false, mode: null });
      expect(trustDirectory).not.toHaveBeenCalled();
    });

    it("should close the readline interface after prompting", async () => {
      mockQuestion.mockResolvedValueOnce("y");

      await checkDirectoryTrust("/untrusted/dir");

      expect(mockClose).toHaveBeenCalled();
    });

    it("should close the readline interface even when user denies", async () => {
      mockQuestion.mockResolvedValueOnce("n");

      await checkDirectoryTrust("/untrusted/dir");

      expect(mockClose).toHaveBeenCalled();
    });

    it("should handle whitespace-padded answers", async () => {
      mockQuestion.mockResolvedValueOnce("  Y  ");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
    });

    it("should handle uppercase answers", async () => {
      mockQuestion.mockResolvedValueOnce("ALWAYS");

      const result = await checkDirectoryTrust("/untrusted/dir");

      expect(result).toEqual({ trusted: true, mode: "full" });
      expect(trustDirectory).toHaveBeenCalledWith("/untrusted/dir");
    });
  });
});
