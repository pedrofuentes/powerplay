// Re-export everything from submodules so existing imports continue to work.

export {
  TrustedDirectoryEntrySchema,
  type TrustedDirectoryEntry,
  CliConfigSchema,
  type CliConfig,
  ProjectConfigSchema,
  type ProjectConfig,
  type EffectiveConfig,
} from "./schema.js";

export {
  getConfigDir,
  ensureConfigDir,
  loadConfig,
  saveConfig,
  getApiKey,
  getApiKeyAsync,
  loadProjectConfig,
  saveProjectConfig,
  getProjectConfigPath,
  hasProjectConfig,
  loadEffectiveConfig,
  getTeamStore,
} from "./loader.js";

export {
  resolveProviderConfig,
  resolveProviderConfigAsync,
} from "./providers.js";

export {
  checkConfigSecurity,
  checkConfigSecurityAsync,
  DEFAULT_PROTECTED_PATTERNS,
  isWithinTempDir,
  type TrustInfo,
  getDirectoryTrustInfo,
  isDirectoryTrusted,
  hasWriteAccess,
  getTrustedDirectories,
  getAllTrustedDirectories,
  cleanupExpiredTrust,
  type TrustOptions,
  trustDirectory,
  untrustDirectory,
  wouldTrustHomeDirectory,
  isFileProtected,
  unprotectFile,
  protectFile,
  isInGitRepo,
  isGitTrackedProtectionEnabled,
} from "./security.js";
