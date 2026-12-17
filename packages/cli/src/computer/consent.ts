import { DEFAULT_COMPUTER_MODE, type ComputerMode } from "./mode.js";
import type { BuddyConfig } from "../config/store.js";

export const COMPUTER_CONSENT_SCOPE = "x11-local" as const;
export const COMPUTER_CONSENT_VERSION = 1 as const;

export interface ComputerConsentRecord {
  status: "granted" | "denied";
  decidedAt: string;
  version: 1;
  scope: "x11-local";
}

export function hasComputerConsentDecision(config: BuddyConfig): boolean {
  return config.computer?.consent !== undefined;
}

export function isComputerConsentGranted(config: BuddyConfig): boolean {
  return config.computer?.consent?.status === "granted";
}

export function applyComputerConsentDecision(
  config: BuddyConfig,
  granted: boolean,
  decidedAt = new Date().toISOString(),
): BuddyConfig {
  return {
    ...config,
    computer: {
      mode: config.computer?.mode ?? DEFAULT_COMPUTER_MODE,
      consent: {
        status: granted ? "granted" : "denied",
        decidedAt,
        version: COMPUTER_CONSENT_VERSION,
        scope: COMPUTER_CONSENT_SCOPE,
      },
    },
  };
}

export function ensureComputerModeDefault(config: BuddyConfig): BuddyConfig {
  if (config.computer?.mode) return config;
  return {
    ...config,
    computer: {
      ...(config.computer ?? {}),
      mode: DEFAULT_COMPUTER_MODE,
    } as BuddyConfig["computer"],
  };
}

export function resolveComputerMode(config: BuddyConfig): ComputerMode {
  return config.computer?.mode ?? DEFAULT_COMPUTER_MODE;
}
