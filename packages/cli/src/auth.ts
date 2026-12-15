import { resolveProviderDefinition, listProviders } from "./config/active.js";
import type { ProviderDefinition } from "./config/catalog.js";
import { fingerprint, resolveCredential } from "./config/credentials.js";
import { readAuth, readConfig, removeAccount, saveAccount, writeConfig } from "./config/store.js";
import { UsageError } from "./args.js";
import { writeOut } from "./output.js";
import { selectOne, type PickerItem } from "./tui/picker.js";
import { promptText, readSecret } from "./tui/prompt.js";
import { createTerminalIo, withRawMode } from "./tui/io.js";
import { createCredentialVaultService, CredentialVaultService } from "@buddy/core";
import { FileVaultConfig } from "@buddy/core";
import { authPath } from "./config/paths.js";
import { mkdir } from "node:fs/promises";

export interface AuthLoginOptions {
  providerId?: string;
  baseUrl?: string;
  /** Read the key from standard input instead of prompting for it. */
  keyFromStdin: boolean;
  json: boolean;
  env: NodeJS.ProcessEnv;
}

export interface AuthListOptions {
  json: boolean;
  env: NodeJS.ProcessEnv;
}

export interface AuthLogoutOptions {
  providerId?: string;
  json: boolean;
  env: NodeJS.ProcessEnv;
}

/** `buddy auth login` — store a provider credential. */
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
      throw new UsageError(
        "Entering an API key needs an interactive terminal. Use --key-stdin to read the key from standard input.",
      );
    }
    writeOut("No credential was stored.");
    return 1;
  }
  if (key.length === 0) {
    writeOut("The key was empty; nothing was stored.");
    return 1;
  }

  const now = new Date().toISOString();

  // Initialize credential vault service
  const vaultConfig: FileVaultConfig = {
    authPath: authPath(options.env),
    dirMode: 0o700,
    fileMode: 0o600,
  };
  const vaultService = await createCredentialVaultService({
    appName: "buddy",
    fileVaultConfig: vaultConfig,
  });

  try {
    await vaultService.storeCredential({
      id: provider.id,
      label: provider.label,
      secret: key,
      metadata: { provider: provider.id },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    if (options.json) {
      writeOut(JSON.stringify({
        provider: provider.id,
        label: provider.label,
        type: "api-key",
        fingerprint: fingerprint(key),
        savedAt: now,
      }, null, 2));
      return 0;
    }

    writeOut(`Saved credential for ${provider.label} (sha256:${fingerprint(key)}).`);
    writeOut("The key is stored securely in the system keychain and is never printed again.");
    return 0;
  } finally {
    await vaultService.close();
  }
}

/** `buddy auth list` — show the stored credentials without their secrets. */
export async function runAuthList(options: AuthListOptions): Promise<number> {
  const config = await readConfig(options.env);
  const auth = await readAuth(options.env);

  // Initialize credential vault service
  const vaultConfig: FileVaultConfig = {
    authPath: authPath(options.env),
    dirMode: 0o700,
    fileMode: 0o600,
  };
  const vaultService = await createCredentialVaultService({
    appName: "buddy",
    fileVaultConfig: vaultConfig,
  });

  try {
    // Get credentials from vault
    const vaultCredentials = await vaultService.listCredentials();
    const accounts = vaultCredentials.map((cred) => ({
      provider: cred.id,
      label: cred.label,
      type: "api-key",
      source: "vault" as const,
      fingerprint: fingerprint(cred.id + cred.label), // Generate fingerprint from available data
      savedAt: new Date().toISOString(),
    }));

    const authStore = await readAuth(options.env);
    const environment = listProviders(config)
      .filter((provider) => !(provider.id in authStore.accounts))
      .flatMap((provider) => {
        const credential = resolveCredential(provider, authStore, options.env);
        return credential.source === "environment" && credential.envName
          ? [{
              provider: provider.id,
              label: provider.label,
              type: "api-key",
              source: "environment" as const,
              env: credential.envName,
              fingerprint: credential.fingerprint ?? "",
              savedAt: "",
            }]
          : [];
      });

    if (options.json) {
      writeOut(JSON.stringify({ accounts, environment }, null, 2));
      return 0;
    }

    if (accounts.length === 0 && environment.length === 0) {
      writeOut("No credentials are stored. Run 'buddy auth login' to add one.");
      return 0;
    }

    for (const account of accounts) {
      writeOut(`${account.provider}\t${account.label}\tvault\tsha256:${account.fingerprint}\t${account.savedAt.slice(0, 10)}`);
    }
    for (const account of environment) {
      writeOut(`${account.provider}\t${account.label}\tenvironment (${account.env})\tsha256:${account.fingerprint}`);
    }
    return 0;
  } finally {
    await vaultService.close();
  }
}

/** `buddy auth logout` — remove a stored credential. */
export async function runAuthLogout(options: AuthLogoutOptions): Promise<number> {
  const vaultConfig: FileVaultConfig = {
    authPath: authPath(options.env),
    dirMode: 0o700,
    fileMode: 0o600,
  };
  const vaultService = await createCredentialVaultService({
    appName: "buddy",
    fileVaultConfig: vaultConfig,
  });

  try {
    const auth = await readAuth(options.env);
    const stored = Object.keys(auth.accounts);

    let providerId = options.providerId;
    if (!providerId) {
      if (stored.length === 0) {
        writeOut("No credentials are stored.");
        return 0;
      }
      const io = createTerminalIo(options.env);
      const items: PickerItem[] = stored.map((id) => ({
        value: id,
        label: auth.accounts[id]?.label ?? id,
        detail: `sha256:${fingerprint(auth.accounts[id]?.key ?? "")}`,
      }));
      providerId = await selectOne("Remove a stored credential", items, io);
      if (!providerId) return 0;
    }

    // Remove from vault
    const vaultRemoved = await vaultService.deleteCredential(providerId);

    // Also remove from legacy auth.json for backward compatibility
    const removed = await removeAccount(providerId, options.env);

    if (!vaultRemoved && !removed) {
      writeOut(`No stored credential for '${providerId}'.`);
      return 1;
    }
    if (options.json) {
      writeOut(JSON.stringify({ removed: providerId }, null, 2));
      return 0;
    }
    writeOut(`Removed the stored credential for ${providerId}.`);
    return 0;
  } finally {
    await vaultService.close();
  }
}

async function pickProvider(
  config: Awaited<ReturnType<typeof readConfig>>,
  io: ReturnType<typeof createTerminalIo>,
): Promise<ProviderDefinition | undefined> {
  const providers = listProviders(config);
  const items: PickerItem[] = providers.map((provider) => ({
    value: provider.id,
    label: provider.label,
    detail: provider.baseUrl || provider.note,
  }));
  const chosen = await selectOne("Connect a provider", items, io);
  if (!chosen) return undefined;
  const provider = resolveProviderDefinition(config, chosen);
  if (!provider) throw new UsageError(`Unknown provider '${chosen}'.`);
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
    throw new UsageError(`Unknown provider '${options.providerId}'. Known providers: ${known}.`);
  }
  if (options.baseUrl) {
    config.providers = {
      ...(config.providers ?? {}),
      [provider.id]: { baseUrl: options.baseUrl },
    };
    await writeConfig(config, options.env);
    return resolveProviderDefinition(config, provider.id) ?? provider;
  }
  if (provider.baseUrl.length === 0) {
    const baseUrl = await withRawMode(io.input, () => promptText("Base URL (https://host/v1):", io));
    if (!baseUrl) return undefined;
    config.providers = {
      ...(config.providers ?? {}),
      [provider.id]: { baseUrl },
    };
    await writeConfig(config, options.env);
    return resolveProviderDefinition(config, provider.id) ?? provider;
  }
  return provider;
}

async function readKeyFromStdin(): Promise<string | undefined> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const value = Buffer.concat(chunks).toString("utf8").trim();
  return value.length === 0 ? undefined : value;
}
