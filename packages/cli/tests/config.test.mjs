import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, stat, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readConfig, writeConfig, readAuth, writeAuth, saveAccount, removeAccount, clearAuth, authFileMode, ConfigError } from '../dist/config/store.js';
import { resolveCredential, fingerprint } from '../dist/config/credentials.js';
import { parseModelRef, formatModelRef } from '../dist/config/model-ref.js';
import { resolveProviderDefinition, listProviders } from '../dist/config/active.js';
import { findBuiltinProvider } from '../dist/config/catalog.js';

async function tempConfigDir() {
  const directory = await mkdtemp(join(tmpdir(), 'buddy-config-'));
  return { env: { BUDDY_CONFIG_DIR: directory }, directory };
}

test('the configuration file keeps no secrets and uses predictable permissions', async () => {
  const { env, directory } = await tempConfigDir();
  await writeConfig({ version: 1, provider: 'openai', model: 'gpt-4o-mini' }, env);

  const config = await readConfig(env);
  assert.equal(config.provider, 'openai');
  assert.equal(config.model, 'gpt-4o-mini');

  const fileMode = (await stat(join(directory, 'config.json'))).mode & 0o777;
  assert.equal(fileMode, 0o644);
  const dirMode = (await stat(directory)).mode & 0o777;
  assert.equal(dirMode, 0o700);
});

test('the credential file is owner-only and round-trips', async () => {
  const { env, directory } = await tempConfigDir();
  await saveAccount({
    providerId: 'openai',
    label: 'OpenAI',
    type: 'api-key',
    key: 'sk-secret-value',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }, env);

  const mode = await authFileMode(env);
  assert.equal(mode, 0o600, 'the credential file must not be readable by other users');
  assert.equal((await stat(directory)).mode & 0o777, 0o700);

  const auth = await readAuth(env);
  assert.equal(auth.accounts.openai.key, 'sk-secret-value');
  assert.equal(auth.accounts.openai.type, 'api-key');
});

test('a corrupt credential file is reported instead of being overwritten', async () => {
  const { env, directory } = await tempConfigDir();
  await mkdir(directory, { recursive: true });
  await writeFile(join(directory, 'auth.json'), '{ not json', 'utf8');

  await assert.rejects(readAuth(env), (error) => {
    assert.ok(error instanceof ConfigError);
    assert.match(error.message, /not valid JSON/);
    return true;
  });

  const raw = await stat(join(directory, 'auth.json'));
  assert.ok(raw.size > 0);
});

test('removing the last credential removes the credential file', async () => {
  const { env, directory } = await tempConfigDir();
  await saveAccount({
    providerId: 'openai',
    label: 'OpenAI',
    type: 'api-key',
    key: 'sk-secret-value',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  }, env);

  assert.equal(await removeAccount('openai', env), true);
  assert.equal(await removeAccount('openai', env), false);
  await clearAuth(env);
  assert.equal(await authFileMode(env), undefined);
});

test('credential precedence is explicit environment, saved account, provider environment', async () => {
  const { env } = await tempConfigDir();
  const provider = findBuiltinProvider('openai');
  assert.ok(provider);

  const auth = { version: 1, accounts: {} };
  assert.equal(resolveCredential(provider, auth, {}).source, 'none');

  const fromEnvironment = resolveCredential(provider, auth, { OPENAI_API_KEY: 'env-key' });
  assert.equal(fromEnvironment.source, 'environment');
  assert.equal(fromEnvironment.envName, 'OPENAI_API_KEY');

  const withAccount = {
    version: 1,
    accounts: {
      openai: {
        providerId: 'openai',
        label: 'OpenAI',
        type: 'api-key',
        key: 'saved-key',
        createdAt: '',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    },
  };
  const saved = resolveCredential(provider, withAccount, { OPENAI_API_KEY: 'env-key' });
  assert.equal(saved.source, 'account');
  assert.equal(saved.key, 'saved-key');

  const explicit = resolveCredential(provider, withAccount, { OPENAI_API_KEY: 'env-key', OTHER_KEY: 'other' }, { explicitEnvName: 'OTHER_KEY' });
  assert.equal(explicit.source, 'environment');
  assert.equal(explicit.key, 'other');
});

test('a credential fingerprint identifies a key without revealing it', () => {
  const value = fingerprint('sk-secret-value');
  assert.match(value, /^[0-9a-f]{12}$/);
  assert.equal(value, fingerprint('sk-secret-value'));
  assert.notEqual(value, fingerprint('sk-other-value'));
  assert.equal(value.includes('secret'), false);
});

test('model references split on the first slash only', () => {
  assert.deepEqual(parseModelRef('openai/gpt-4o-mini'), { provider: 'openai', model: 'gpt-4o-mini' });
  assert.deepEqual(parseModelRef('openrouter/anthropic/claude-sonnet-5.5'), {
    provider: 'openrouter',
    model: 'anthropic/claude-sonnet-5.5',
  });
  assert.equal(parseModelRef('gpt-4o-mini'), undefined);
  assert.equal(parseModelRef('/gpt-4o'), undefined);
  assert.equal(parseModelRef('openai/'), undefined);
  assert.equal(formatModelRef({ provider: 'openai', model: 'gpt-4o' }), 'openai/gpt-4o');
});

test('a configured endpoint overrides a built-in provider', () => {
  const config = {
    version: 1,
    providers: { openai: { baseUrl: 'https://proxy.example.test/v1', label: 'Proxy' } },
  };
  const provider = resolveProviderDefinition(config, 'openai');
  assert.equal(provider.baseUrl, 'https://proxy.example.test/v1');
  assert.equal(provider.label, 'Proxy');
  assert.equal(resolveProviderDefinition(config, 'unknown'), undefined);
  assert.ok(listProviders(config).some((entry) => entry.id === 'openai'));
});

test('per-model capabilities are persisted and resolved without inferring from model names', async () => {
  const { env } = await tempConfigDir();
  const capabilities = ['chat', 'tool-calling', 'vision'];
  await writeConfig({
    version: 1,
    provider: 'nvidia',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    providers: {
      nvidia: {
        baseUrl: 'https://integrate.api.nvidia.com/v1',
        modelCapabilities: { 'nvidia/nemotron-3.5-super-vl-120b-a12b': capabilities },
      },
    },
  }, env);
  const config = await readConfig(env);
  const provider = resolveProviderDefinition(config, 'nvidia');
  assert.deepEqual(provider.modelCapabilities['nvidia/nemotron-3.5-super-vl-120b-a12b'], capabilities);
  assert.deepEqual(listProviders(config).find((entry) => entry.id === 'nvidia').modelCapabilities['nvidia/nemotron-3.5-super-vl-120b-a12b'], capabilities);
});

test('configuration rejects unknown or malformed model capabilities', async () => {
  const { env } = await tempConfigDir();
  await assert.rejects(writeConfig({
    version: 1,
    providers: { nvidia: { baseUrl: 'https://provider.example.test/v1', modelCapabilities: { model: ['vision-ish'] } } },
  }, env), /invalid capabilities/i);
  await assert.rejects(writeConfig({
    version: 1,
    providers: { nvidia: { baseUrl: 'https://provider.example.test/v1', modelCapabilities: [] } },
  }, env), /invalid modelCapabilities/i);
});
