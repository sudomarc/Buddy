import test from "node:test";
import assert from "node:assert/strict";
import { applyComputerConsentDecision, ensureComputerModeDefault, hasComputerConsentDecision, isComputerConsentGranted } from "../dist/computer/consent.js";

test("applyComputerConsentDecision stores one-time decision and default mode", () => {
  const config = { version: 1 };
  const next = applyComputerConsentDecision(config, true, "2026-01-01T00:00:00.000Z");
  assert.equal(hasComputerConsentDecision(next), true);
  assert.equal(isComputerConsentGranted(next), true);
  assert.equal(next.computer.mode, "demande");
  assert.deepEqual(next.computer.consent, {
    status: "granted",
    decidedAt: "2026-01-01T00:00:00.000Z",
    version: 1,
    scope: "x11-local",
  });
});

test("applyComputerConsentDecision preserves existing mode and records denial", () => {
  const config = { version: 1, computer: { mode: "observation" } };
  const next = applyComputerConsentDecision(config, false, "2026-01-02T00:00:00.000Z");
  assert.equal(next.computer.mode, "observation");
  assert.equal(next.computer.consent.status, "denied");
  assert.equal(isComputerConsentGranted(next), false);
});

test("ensureComputerModeDefault does not override explicit mode", () => {
  const config = { version: 1, computer: { mode: "libre" } };
  assert.equal(ensureComputerModeDefault(config), config);
});
