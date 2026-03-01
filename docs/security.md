# Security Architecture

Powerplay implements defense-in-depth security to ensure AI agents operate safely within defined boundaries.

## Threat Model

### Risks Addressed

| Threat                          | Impact                        | Mitigation                                    |
| ------------------------------- | ----------------------------- | --------------------------------------------- |
| **Arbitrary command execution** | System compromise             | Command allowlist/denylist with user approval |
| **File system access**          | Data exfiltration, corruption | Working directory sandbox                     |
| **Path traversal**              | Access to sensitive files     | Path validation, sandbox enforcement          |
| **Credential exposure**         | API key theft                 | Environment isolation, audit logging          |
| **Resource exhaustion**         | DoS, cost overruns            | Token budgets, rate limiting                  |
| **Malicious tool injection**    | Arbitrary code execution      | Tool validation, sandbox mode                 |

## Security Layers

### 1. Command Execution Guardrails

Agents may need to execute shell commands. The security policy controls what's allowed:

```typescript
interface CommandPolicy {
  /**
   * Mode: 'strict' requires explicit allowlist,
   * 'permissive' allows all except denylist,
   * 'interactive' prompts for unknown commands
   */
  mode: "strict" | "permissive" | "interactive";

  /** Commands that are always allowed (in strict mode) */
  allowlist: string[];

  /** Commands that are always blocked */
  denylist: string[];

  /** Commands that require user approval each time */
  requireApproval: string[];

  /** Commands permanently approved by the user */
  permanentlyApproved: string[];
}
```

#### Default Denylist

These commands are blocked by default as they pose significant risk:

**Destructive Operations:**

- `rm -rf /`, `rm -rf ~`, `rm -rf *` (recursive delete of root/home/all)
- `format`, `mkfs`, `fdisk` (disk formatting)
- `dd` (raw disk access)

**Privilege Escalation:**

- `sudo`, `su`, `runas` (running as different user)
- `chmod 777`, `chmod -R 777` (world-writable permissions)
- `chown`, `chgrp` (ownership changes)

**Network/Remote Access:**

- `curl | sh`, `wget | sh` (remote code execution)
- `nc`, `netcat`, `ncat` (network backdoors)
- `ssh`, `scp` (remote access)
- `ftp`, `sftp` (file transfer)

**System Modification:**

- `shutdown`, `reboot`, `halt`, `poweroff`
- `kill -9`, `killall`, `pkill`
- Environment variable exports with sensitive names

**Git Dangerous Operations:**

- `git push --force`
- `git reset --hard` on non-working-directory repos
- `git clean -fdx` (deletes untracked files)

### 2. File System Sandbox

Agents are restricted to operate within a defined sandbox:

```typescript
interface FileSystemPolicy {
  /** Root directory for agent operations (defaults to cwd) */
  workingDirectory: string;

  /** Whether to allow operations above workingDirectory */
  allowParentAccess: boolean; // default: false

  /** Paths that are always blocked (absolute or relative patterns) */
  blockedPaths: string[];

  /** File patterns that are read-only */
  readOnlyPatterns: string[];

  /** Maximum file size agents can create (bytes) */
  maxFileSize: number;
}
```

#### Default Blocked Paths

- `~/.ssh/`, `~/.gnupg/` (credentials)
- `~/.aws/`, `~/.azure/`, `~/.gcloud/` (cloud credentials)
- `~/.config/`, `~/.local/` (user config)
- `/etc/`, `/var/`, `/usr/` (system directories)
- `.env`, `.env.*` files (environment secrets)
- `*.pem`, `*.key`, `*.pfx` (certificates/keys)

#### Directory Trust

Before agents can operate in a directory, it must be explicitly trusted. This adds an extra layer of confirmation to prevent accidental file modifications.

**Trust prompt** (shown on first `powerplay run` in a directory):

```
⚠️  Directory not trusted: /home/user/projects/my-app
Agents will have read/write access to files in this directory.

Trust this directory? [y]es / [a]lways / [n]o:
```

- `y` (yes) — Trust for this session only
- `a` (always) — Permanently add to `~/.powerplay/config.json`
- `n` (no) — Abort the command

**Managing trust:**

```bash
powerplay security trust              # Trust current directory (full access)
powerplay security trust --read-only  # Trust with read-only access
powerplay security trust --expires 24 # Trust expires in 24 hours
powerplay security untrust /path      # Remove trust
powerplay security list-trusted       # List all trusted dirs
powerplay security list-trusted --all # Include expired entries
powerplay security list-trusted --cleanup  # Remove expired entries
```

**Trust modes:**

- `full` (default) — Read, write, and delete access
- `read-only` — Read access only, no modifications

**Automatic trust:**
The following directories are implicitly trusted:

- **System temp directories** — `$TEMP`, `$TMPDIR`, `/tmp` (full access)
- **Directories with `.powerplay.json`** — Project configs indicate trusted workspace (full access)
- **Sandbox directories** — When dev mode is enabled

**Trust storage** — `~/.powerplay/config.json`:

```json
{
  "trustedDirectories": [
    { "path": "/home/user/projects/my-app", "mode": "full" },
    { "path": "/home/user/projects/read-only-app", "mode": "read-only" },
    { "path": "/tmp/experiment", "mode": "full", "expiresAt": "2024-12-31T23:59:59Z" }
  ]
}
```

**Important:** Never trust your home directory. Agents would have access to all personal files.

#### Protected Files

Certain sensitive files are protected even within trusted directories. Agents cannot read or modify these files unless explicitly unprotected.

**Default protected patterns:**

- `.env`, `.env.*` — Environment secrets
- `*.pem`, `*.key`, `*.p12`, `*.pfx` — Certificates/keys
- `id_rsa*`, `id_ed25519*`, `id_ecdsa*` — SSH keys
- `*.gpg`, `*.asc` — GPG keys
- `.npmrc`, `.pypirc`, `.netrc`, `.git-credentials` — Credential files
- `**/credentials.json`, `**/service-account*.json` — Cloud credentials
- `**/.aws/credentials`, `**/.kube/config` — Cloud configs

**Managing protected files:**

```bash
powerplay security protected-files     # List all patterns
powerplay security unprotect file.env  # Allow agent access
powerplay security protect file.env    # Re-protect a file
```

**Config override** — `~/.powerplay/config.json`:

```json
{
  "unprotectedFiles": ["/path/to/explicitly/allowed.env"]
}
```

#### Git-Tracked File Protection

Enable extra protection for files within git repositories:

```bash
powerplay security git-protect --on   # Enable protection
powerplay security git-protect --off  # Disable protection
powerplay security git-protect        # Show current status
```

When enabled, agents are more cautious about modifying tracked files and may request additional confirmation.

### 3. Permission Escalation System

When an agent needs to perform a restricted action:

1. **Check policy** - Is this explicitly allowed/denied?
2. **If unknown in interactive mode** - Prompt user:

   ```
   ⚠️  Agent "developer" wants to execute: npm install lodash

   [a] Allow once
   [p] Allow permanently (add to allowlist)
   [d] Deny once
   [b] Block permanently (add to denylist)
   [?] Show full command details
   ```

3. **Log decision** - Record what was allowed/denied for audit

### 4. Tool Validation

Plugins and tools are validated before execution:

```typescript
interface ToolPolicy {
  /** Whether to allow loading external plugins */
  allowExternalPlugins: boolean;

  /** Trusted plugin sources (npm scopes, git repos) */
  trustedSources: string[];

  /** Whether tools can access network */
  allowNetworkAccess: boolean;

  /** Whether tools can spawn subprocesses */
  allowSubprocesses: boolean;
}
```

### 5. Audit Logging

All security-relevant events are logged:

```typescript
interface AuditEntry {
  timestamp: Date;
  agentId: string;
  action:
    | "command_exec"
    | "file_read"
    | "file_write"
    | "file_delete"
    | "tool_call"
    | "permission_request"
    | "permission_denied";
  target: string; // command, path, or tool name
  allowed: boolean;
  approvedBy?: "policy" | "user" | "permanent";
  details?: Record<string, unknown>;
}
```

Logs are stored in `~/.powerplay/audit.log` (JSON Lines format).

## Configuration

Security is configured in `~/.powerplay/config.json`:

```json
{
  "security": {
    "commandPolicy": {
      "mode": "interactive",
      "denylist": ["rm -rf", "sudo", "format"],
      "allowlist": ["npm", "pnpm", "yarn", "node", "git status", "git diff"],
      "requireApproval": ["git commit", "git push"],
      "permanentlyApproved": []
    },
    "fileSystemPolicy": {
      "allowParentAccess": false,
      "blockedPaths": [".env", "*.key", ".ssh/"],
      "readOnlyPatterns": ["package-lock.json", "pnpm-lock.yaml"],
      "maxFileSize": 10485760
    },
    "toolPolicy": {
      "allowExternalPlugins": false,
      "trustedSources": ["@powerplay/*"],
      "allowNetworkAccess": true,
      "allowSubprocesses": false
    },
    "auditLog": {
      "enabled": true,
      "retentionDays": 30,
      "logPath": "~/.powerplay/audit.log"
    }
  }
}
```

## CLI Commands

### View Security Status

```bash
powerplay security status
```

Shows current security configuration, recent audit events, and any warnings.

### Manage Permissions

```bash
# List all permissions
powerplay security permissions

# Add to allowlist
powerplay security allow "npm install"

# Add to denylist
powerplay security deny "rm -rf"

# Remove a rule
powerplay security remove "npm install"

# Reset to defaults
powerplay security reset
```

### View Audit Log

```bash
# Recent events
powerplay security audit

# Filter by agent
powerplay security audit --agent developer

# Filter by action
powerplay security audit --action command_exec

# Export for analysis
powerplay security audit --format json > audit.json
```

## Best Practices

1. **Start with `interactive` mode** - Learn what your agents need before locking down
2. **Review audit logs regularly** - Catch unexpected behavior early
3. **Use separate configs for dev/prod** - More permissive in development
4. **Keep denylist minimal but strong** - Focus on truly dangerous commands
5. **Allowlist specific commands** - `git commit -m` not just `git`
6. **Sandbox per-project** - Different projects may need different permissions
7. **Secure the web dashboard** - Set `POWERPLAY_API_TOKEN` when the dashboard is network-accessible (see [Configuration > Web Dashboard Authentication](configuration.md#web-dashboard-authentication))

## Escape Hatches

For advanced users who need to bypass security:

```bash
# Run a single command with elevated permissions (requires explicit flag)
powerplay run --unsafe --allow-all

# Temporarily disable sandbox (shows warning)
POWERPLAY_UNSAFE=1 powerplay run
```

These are logged with elevated severity and should only be used when necessary.
