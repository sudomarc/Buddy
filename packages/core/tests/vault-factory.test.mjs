import test from "node:test";
import assert from "node:assert/strict";
import {
  SecureVaultUnavailableError,
  createBestVault,
  createVaultByName,
} from "../dist/index.js";

test("production vault factory rejects plaintext file storage explicitly", async () => {
  const previous = process.env.BUDDY_VAULT_BACKEND;
  process.env.BUDDY_VAULT_BACKEND = "file";
  try {
    await assert.rejects(
      createBestVault({ appName: "buddy-test" }, { authPath: "/tmp/unused", dirMode: 0o700, fileMode: 0o600 }),
      (error) => error instanceof SecureVaultUnavailableError && /plaintext file vault is disabled/i.test(error.message),
    );
  } finally {
    if (previous === undefined) delete process.env.BUDDY_VAULT_BACKEND;
    else process.env.BUDDY_VAULT_BACKEND = previous;
  }
});

test("unverified platform vaults cannot be selected by the production factory", async () => {
  for (const backend of ["wincred", "keychain", "unknown-backend"]) {
    const previous = process.env.BUDDY_VAULT_BACKEND;
    process.env.BUDDY_VAULT_BACKEND = backend;
    try {
      await assert.rejects(
        createBestVault({ appName: "buddy-test" }, { authPath: "/tmp/unused", dirMode: 0o700, fileMode: 0o600 }),
        (error) => error instanceof SecureVaultUnavailableError,
      );
    } finally {
      if (previous === undefined) delete process.env.BUDDY_VAULT_BACKEND;
      else process.env.BUDDY_VAULT_BACKEND = previous;
    }
  }
});

test("native Windows and macOS backends remain unavailable until security verification", async () => {
  assert.equal(await createVaultByName("wincred", { appName: "buddy-test" }), null);
  assert.equal(await createVaultByName("keychain", { appName: "buddy-test" }), null);
});
