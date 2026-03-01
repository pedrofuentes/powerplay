# Release Process

This document describes the release process and branching strategy for Powerplay.

## Release Channels

Powerplay supports three release channels:

| Channel    | npm Tag  | Stability          | Audience       |
| ---------- | -------- | ------------------ | -------------- |
| **stable** | `latest` | Production-ready   | All users      |
| **beta**   | `beta`   | Release candidates | Early adopters |
| **edge**   | `next`   | Latest development | Contributors   |

### Installing a Channel

```bash
# Stable (default)
npm install -g @powerplay/cli

# Beta
npm install -g @powerplay/cli@beta

# Edge (nightly)
npm install -g @powerplay/cli@next
```

### Self-Update

Users can update via the CLI:

```bash
# Update within current channel
powerplay update

# Check for updates without installing
powerplay update --check

# Update to a specific channel
powerplay update --channel beta

# Set default channel
powerplay update channel edge
```

## Branching Strategy

We use a simplified trunk-based development model:

```
main ──────────────────────────────────────────▶ edge (nightly)
  │
  ├── v1.0.0-beta.1 ──────────────────────────▶ beta
  ├── v1.0.0-beta.2 ──────────────────────────▶ beta
  │
  └── v1.0.0 ─────────────────────────────────▶ stable
```

### Branch Rules

| Branch/Tag  | Purpose            | CI                 | npm publish           |
| ----------- | ------------------ | ------------------ | --------------------- |
| `main`      | Development trunk  | ✓ CI on every push | Nightly edge releases |
| `v*-beta.*` | Release candidates | ✓ CI + release     | `@beta`               |
| `v*`        | Stable releases    | ✓ CI + release     | `@latest`             |

### No Long-Lived Branches

We avoid maintaining multiple long-lived branches (like `develop`, `staging`, `production`). Instead:

1. **All development happens on `main`**
2. **Beta releases** are tags from main when ready: `v1.0.0-beta.1`
3. **Stable releases** are tags from main after beta: `v1.0.0`

## Creating a Release

### Stable Release

1. Ensure all tests pass on `main`
2. Update `CHANGELOG.md` with release notes
3. Create and push a version tag:

```bash
git tag v1.0.0
git push origin v1.0.0
```

4. GitHub Actions automatically:
   - Runs CI
   - Publishes to npm with `@latest` tag
   - Creates GitHub Release with auto-generated notes

### Beta Release

```bash
git tag v1.0.0-beta.1
git push origin v1.0.0-beta.1
```

### Edge Release (Automatic)

Edge releases are automatic:

- **Nightly**: Runs at 2 AM UTC if there are new commits
- **Manual**: Trigger via GitHub Actions workflow_dispatch

## Version Numbering

We follow [Semantic Versioning](https://semver.org/):

- `MAJOR.MINOR.PATCH` for stable releases
- `MAJOR.MINOR.PATCH-beta.N` for beta releases
- `MAJOR.MINOR.PATCH-edge.YYYYMMDD` for nightly edge releases

### Examples

```
1.0.0              # Stable release
1.1.0-beta.1       # First beta for 1.1.0
1.1.0-beta.2       # Second beta
1.1.0              # Stable 1.1.0 after beta cycle
1.1.1-edge.20260225  # Nightly edge build
```

## GitHub Actions Workflows

### CI (`ci.yml`)

- Runs on every push and PR to `main`
- Build, lint, format check, test with coverage
- Required for all merges

### Release (`release.yml`)

- Triggered by version tags (`v*`)
- Determines channel from tag (beta/stable)
- Publishes to npm with correct tag
- Creates GitHub Release

### Nightly (`nightly.yml`)

- Runs at 2 AM UTC daily
- Skips if no changes since last release
- Publishes edge version to `@next` tag

## Rollback

If a release has issues:

### Stable/Beta

```bash
# Unpublish (within 72 hours only)
npm unpublish @powerplay/cli@1.0.0

# Or deprecate (safer)
npm deprecate @powerplay/cli@1.0.0 "Critical bug, use 0.9.0"
```

### Point Users to Previous Version

```bash
# Move the 'latest' tag to a previous version
npm dist-tag add @powerplay/cli@0.9.0 latest
```

## Required Secrets

Configure these in GitHub repository settings:

| Secret      | Purpose                      |
| ----------- | ---------------------------- |
| `NPM_TOKEN` | npm publish automation token |

## Post-Release Checklist

- [ ] Verify npm package: `npm view @powerplay/cli`
- [ ] Test installation: `npm install -g @powerplay/cli@<tag>`
- [ ] Verify `powerplay --version` shows correct version
- [ ] Check GitHub Release notes
- [ ] Announce on relevant channels (if major release)
