import { resolveProviderDefinition, listProviders } from "./config/active.js";
import type { ProviderDefinition } from "./config/catalog.js";
import { fingerprint, resolveCredential } from "./config/credentials.js";
import { readConfig, writeConfig } from "./config/store.js";
import { emptyAuthStore, loadVaultAuth, openCredentialVault } from "./config/vault.js";
import { UsageError } from "./args.js";
import { writeOut } from "./output.js";
import { selectOne, type PickerItem } from "./tui/picker.js";
import { promptText, readSecret } from "./tui/prompt.js";
import { createTerminalIo, withRawMode } from "./tui/io.js";

export interface AuthLoginOptions {
  providerId?: string;
  baseUrl?: string;
  /** Read the key from standard input instead of prompting for it. */
  keyFromStdin: boolean;
  json: boolean;
  env: NodeJS.ProcessEnv;
}

export interface AuthListOptions { json: boolean; env: NodeJS.ProcessEnv; }
export interface AuthLogoutOptions { providerId?: string; json: boolean; env: NodeJS.ProcessEnv; }

/** `buddy auth login` — save a provider key in the verified OS credential vault. */
export async function runAuthLogin(options: AuthLoginOptions): Promise<number> {
  const config = await readConfig(options.env);
  const io = createTerminalIo(options.env);
  const provider = options.providerId
    ? await resolveLoginProvider(options, config, io)
    : await pickProvider(config, io);
  if (!provider) return 0;

  const key = options.keyFromStdin
    ? await readKeyFromStdin()
    : io.interactive
      ? await withRawMode(io.input, () => readSecret(`${provider.label} API key:`, io))
      : undefined;
  if (key === undefined) {
    if (!options.keyFromStdin && !io.interactive) {
      throw new UsageError("Entering an API key needs an interactive terminal. Use --key-stdin to read the key from standard input.");
    }
    writeOut("No credential was stored.");
    return 1;
  }
  if (key.length === 0) { writeOut("The key was empty; nothing was stored."); return 1; }

  const vault = await openCredentialVault(options.env);
  try {
    const loaded = await loadVaultAuth(vault, options.env);
    if (loaded.warning) writeOut(loaded.warning);
    const now = new Date().toISOString();
    const previous = loaded.auth.accounts[provider.id];
    await vault.storeCredential({
      id: provider.id,
      label: provider.label,
      secret: key,
      metadata: { provider: provider.id },
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    });
    const saved = await vault.getCredential(provider.id);
    if (!saved || saved.secret !== key) {
      throw new Error("The OS keyring did not return the credential unchanged; no plaintext fallback was used.");
    }

    if (!config.provider || (config.provider === provider.id && !config.model && provider.defaultModel)) {
      config.provider = provider.id;
      if (provider.defaultModel && !config.model) config.model = provider.defaultModel;
      await writeConfig(config, options.env).catch(() => undefined);
    }

    const result = { provider: provider.id, label: provider.label, type: "api-key", fingerprint: fingerprint(key), savedAt: now };
    if (options.json) writeOut(JSON.stringify(result, null, 2));
    else {
      writeOut(`Saved credential for ${provider.label} in the OS keyring (sha256:${fingerprint(key)}).`);
      writeOut("The API key is not stored in auth.json or printed again.");
    }
    return 0;
  } finally {
    await vault.close();
  }
}

/** `buddy auth list` — list OS-keyring and environment credentials without exposing secrets. */
export async function runAuthList(options: AuthListOptions): Promise<number> {
  const config = await readConfig(options.env);
  const vault = await openCredentialVault(options.env);
  try {
    const loaded = await loadVaultAuth(vault, options.env);
    if (loaded.warning) writeOut(loaded.warning);
    const accounts = Object.values(loaded.auth.accounts).map((account) => ({
      provider: account.providerId,
      label: account.label,
      type: "api-key",
      source: "vault" as const,
      fingerprint: fingerprint(account.key),
      savedAt: account.updatedAt,
    }));
    const empty = emptyAuthStore();
    const environment = listProviders(config)
      .filter((provider) => !(provider.id in loaded.auth.accounts))
      .flatMap((provider) => {
        const credential = resolveCredential(provider, empty, options.env);
        return credential.source === "environment" && credential.envName
          ? [{ provider: provider.id, label: provider.label, type: "api-key", source: "environment" as const, env: credential.envName, fingerprint: credential.fingerprint ?? "", savedAt: "" }]
          : [];
      });

    if (options.json) { writeOut(JSON.stringify({ accounts, environment }, null, 2)); return 0; }
    if (accounts.length === 0 && environment.length === 0) {
      writeOut("No credentials are stored in the OS keyring or environment.");
      return 0;
    }
    for (const account of accounts) {
      writeOut(`${account.provider}\t${account.label}\tos-keyring\tsha256:${account.fingerprint}\t${account.savedAt.slice(0, 10)}`);
    }
    for (const account of environment) {
      writeOut(`${account.provider}\t${account.label}\tenvironment (${account.env})\tsha256:${account.fingerprint}`);
    }
    return 0;
  } finally {
    await vault.close();
  }
}

/** `buddy auth logout` — remove a stored key from the OS credential vault. */
export async function runAuthLogout(options: AuthLogoutOptions): Promise<number> {
  const vault = await openCredentialVault(options.env);
  try {
    const loaded = await loadVaultAuth(vault, options.env);
    if (loaded.warning) writeOut(loaded.warning);
    const stored = await vault.listCredentials();
    let providerId = options.providerId;
    if (!providerId) {
      if (stored.length === 0) { writeOut("No credentials are stored in the OS keyring."); return 0; }
      const io = createTerminalIo(options.env);
      const items: PickerItem[] = stored.map((entry) => ({ value: entry.id, label: entry.label }));
      providerId = await selectOne("Remove a stored credential", items, io);
      if (!providerId) return 0;
    }
    const removed = await vault.deleteCredential(providerId);
    if (!removed) { writeOut(`No OS-keyring credential for ${providerId}.`); return 1; }
    if (options.json) writeOut(JSON.stringify({ removed: providerId }, null, 2));
    else writeOut(`Removed the OS-keyring credential for ${providerId}.`);
    return 0;
  } finally {
    await vault.close();
  }
}

async function pickProvider(
  config: Awaited<ReturnType<typeof readConfig>>,
  io: ReturnType<typeof createTerminalIo>,
): Promise<ProviderDefinition | undefined> {
  const providers = listProviders(config);
  const items: PickerItem[] = providers.map((provider) => ({ value: provider.id, label: provider.label, detail: provider.baseUrl || provider.note }));
  const chosen = await selectOne("Connect a provider", items, io);
  if (!chosen) return undefined;
  const provider = resolveProviderDefinition(config, chosen);
  if (!provider) throw new UsageError(`Unknown provider ${chosen}.`);
  return provider;
}

async function resolveLoginProvider(
  options: AuthLoginOptions,
  config: Awaited<ReturnType<typeof readConfig>>,
  io: ReturnType<typeof createTerminalIo>,
): Promise<ProviderDefinition | undefined> {
  const provider = resolveProviderDefinition(config, options.providerId ?? "");
  if (!provider) {
    const known = listProviders(config).map((entry) => entry.id).join(", ");
    throw new UsageError(`Unknown provider ${options.providerId}. Known providers: ${known}.`);
  }
  if (options.baseUrl) {
    config.providers = { ...(config.providers ?? {}), [provider.id]: { ...(config.providers?.[provider.id] ?? {}), baseUrl: options.baseUrl } };
    await writeConfig(config, options.env);
    return resolveProviderDefinition(config, provider.id) ?? provider;
  }
  if (provider.baseUrl.length === 0) {
    const baseUrl = await withRawMode(io.input, () => promptText("Base URL (https://host/v1):", io));
    if (!baseUrl) return undefined;
    config.providers = { ...(config.providers ?? {}), [provider.id]: { ...(config.providers?.[provider.id] ?? {}), baseUrl } };
    await writeConfig(config, options.env);
    return resolveProviderDefinition(config, provider.id) ?? provider;
  }
  return provider;
}

async function readKeyFromStdin(): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  const value = Buffer.concat(chunks).toString("utf8").trim();
  return value.length === 0 ? undefined : value;
}
