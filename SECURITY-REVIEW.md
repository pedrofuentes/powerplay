# Security Review Log

> **IMPORTANT**: A full deep security review is MANDATORY for every release.

---

## Version 0.1.0 — February 25, 2026

**Reviewer**: Automated Security Analysis  
**Scope**: Built-in filesystem and terminal tools for agent execution

### Summary

| Status            | Count |
| ----------------- | ----- |
| 🔴 Critical Fixed | 1     |
| 🟠 High Fixed     | 3     |
| 🟡 Medium (Noted) | 2     |
| 🟢 Low (Noted)    | 2     |

### Critical Vulnerabilities Fixed

#### 1. Command/File Validation Bypass (CRITICAL)

**Location**: `packages/core/src/engine/tools/executor.ts`

**Issue**: `BuiltinToolExecutor.execute()` was using `checkToolCall()` which only checks if external plugins are trusted, but did NOT validate actual command content or file paths against security policies.

**Root Cause**: `checkToolCall()` method:

```typescript
// Only checked if external plugins are allowed - NEVER validated command content
const isExternal = !toolName.startsWith("@powerplay/") && !this.isBuiltInTool(toolName);
return { allowed: true, reason: "Tool allowed" };
```

**Fix**: Changed to use proper validation methods:

- `checkCommand()` for `run_command` tool - validates against deny patterns
- `checkFileOp()` for file operations - validates paths against blocked paths

**Impact**: Agents could execute any shell command (including `rm -rf /`, `format`, etc.) bypassing all security policies.

---

### High Severity Vulnerabilities Fixed

#### 2. Symlink Escape from Sandbox (HIGH)

**Location**: `packages/core/src/engine/tools/filesystem.ts` - `resolveSafePath()`

**Issue**: Path validation used `resolve()` + `relative()` but didn't follow symlinks. Attacker could:

1. Create a symlink inside workingDirectory → `/etc/passwd`
2. Read sensitive files through the symlink

**Fix**: Added `realpathSync()` validation after checking if path exists to resolve symlinks before sandbox verification.

---

#### 3. Environment Variable Leakage (HIGH)

**Location**: `packages/core/src/engine/tools/terminal.ts` - `executeCommand()`

**Issue**: Full `process.env` was passed to spawned commands, leaking:

- API keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`)
- Cloud credentials (`AWS_*`, `AZURE_*`, `GCP_*`)
- Authentication tokens

**Fix**: Implemented environment sanitization with sensitive pattern filtering:

```typescript
const sensitivePatterns = [
  /^(api_?key|secret|token|password|credential|auth)/i,
  /^(aws_|azure_|gcp_|google_)/i,
  /^(openai|anthropic|copilot)/i,
  /^npm_config_/i,
];
```

---

#### 4. Unrestricted Recursive Delete (HIGH)

**Location**: `packages/core/src/engine/tools/filesystem.ts` - `deleteFileHandler()`

**Issue**: Agent could delete entire directory trees with `recursive: true` flag.

**Fix**:

- Added 1000-item safety limit for recursive deletes
- Prevent deletion of the workingDirectory itself
- Symlink-escape check before delete

---

### Medium Severity (Documented)

#### 5. Shell Command Injection

**Location**: `packages/core/src/engine/tools/terminal.ts`

**Status**: Partially mitigated by `CommandValidator` deny patterns

**Recommendation**: Consider argument parsing instead of shell execution for safer command handling.

---

#### 6. Binary File Handling

**Location**: `packages/core/src/engine/tools/filesystem.ts` - `readFileHandler()`

**Issue**: Binary files read as UTF-8 may corrupt or cause issues.

**Recommendation**: Add binary file detection or encoding parameter.

---

### Low Severity (Documented)

#### 7. No Rate Limiting

**Recommendation**: Consider per-agent rate limits on tool calls.

#### 8. Output Truncation

**Note**: Stdout/stderr truncated at 100KB - acceptable for most use cases.

---

### Defense-in-Depth Architecture

The security model now implements proper layered defense:

```
┌─────────────────────────────────────────────────────────┐
│                     Orchestrator                        │
│                  validateToolCalls()                    │
│              (filters tool calls per agent)             │
└─────────────────────────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│                 BuiltinToolExecutor                     │
│           checkCommand() / checkFileOp()                │
│            (validates against policies)                 │
└─────────────────────────────────────────────────────────┘
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
┌─────────────────────────┐   ┌─────────────────────────┐
│    CommandValidator     │   │   FileSystemValidator   │
│  - Deny patterns        │   │  - Blocked paths        │
│  - Allowlist/denylist   │   │  - Sandbox enforcement  │
│  - Interactive approval │   │  - Symlink resolution   │
└─────────────────────────┘   └─────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│                     Tool Handlers                       │
│    - Sandbox path validation (resolveSafePath)         │
│    - Environment sanitization                           │
│    - Resource limits (file size, output, delete count)  │
└─────────────────────────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│                     Audit Logger                        │
│              (records all operations)                   │
└─────────────────────────────────────────────────────────┘
```

---

### Files Modified

- `packages/core/src/engine/tools/executor.ts` - Fixed validation bypass
- `packages/core/src/engine/tools/filesystem.ts` - Added symlink protection, delete limits
- `packages/core/src/engine/tools/terminal.ts` - Added environment sanitization

---

### Verification

- [x] Build passes after fixes
- [x] Existing tests pass
- [ ] Add unit tests for security fixes (TODO)
- [ ] Penetration testing (TODO for v1.0)

---

### Sign-off

**Date**: February 25, 2026  
**Version**: 0.1.0  
**Status**: Development pre-release - Critical issues fixed

---

## Release Checklist Template

For future releases, copy and complete this checklist:

```markdown
## Version X.X.X — [DATE]

### Pre-Release Security Review

- [ ] Full code review of new features
- [ ] Check all tool handlers for input validation
- [ ] Verify sandbox path validation (symlink escape) ← _Implemented: `realpathSync` in `BuiltinToolExecutor.resolvePath()` and `FileSystemValidator.isWithinSandbox()`_
- [ ] Review command execution paths
- [ ] Check environment variable handling
- [ ] Verify security policy enforcement ← _Enhanced: per-agent tool call rate limiting added to `SecurityManager.checkToolCall()`_
- [ ] Test permission handlers
- [ ] Review audit logging coverage
- [ ] Check for dependency vulnerabilities (`pnpm audit`)
- [ ] Update this security review document

### Sign-off

**Reviewer**: **\*\***\_\_\_**\*\***  
**Date**: **\*\***\_\_\_**\*\***  
**Approved for Release**: [ ] Yes / [ ] No
```
