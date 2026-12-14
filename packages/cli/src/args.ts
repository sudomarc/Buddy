/** A user-facing command-line usage error. */
export class UsageError extends Error {
  override readonly name = "UsageError";
}

export interface ParseSpec {
  /** Flags that take a value. */
  value?: readonly string[];
  /** Flags that are switches. */
  boolean?: readonly string[];
}

export interface ParsedArgs {
  positionals: string[];
  values: Map<string, string>;
  switches: Set<string>;
}

/**
 * Parses a small, strict argument list. Unknown or repeated flags are rejected
 * so a typo cannot silently change behavior. `--` ends flag parsing.
 */
export function parseArgs(argv: readonly string[], spec: ParseSpec = {}): ParsedArgs {
  const valueFlags = new Set(spec.value ?? []);
  const booleanFlags = new Set(spec.boolean ?? []);
  const values = new Map<string, string>();
  const switches = new Set<string>();
  const positionals: string[] = [];
  let flagsEnded = false;

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === undefined) continue;
    if (flagsEnded) {
      positionals.push(token);
      continue;
    }
    if (token === "--") {
      flagsEnded = true;
      continue;
    }
    if (!token.startsWith("--")) {
      positionals.push(token);
      continue;
    }

    const body = token.slice(2);
    const equals = body.indexOf("=");
    const name = equals === -1 ? body : body.slice(0, equals);
    if (!valueFlags.has(name) && !booleanFlags.has(name)) {
      throw new UsageError(`Unknown option '--${name}'.`);
    }
    if (switches.has(name) || values.has(name)) {
      throw new UsageError(`Option '--${name}' was provided more than once.`);
    }

    if (booleanFlags.has(name)) {
      if (equals !== -1) throw new UsageError(`Option '--${name}' does not take a value.`);
      switches.add(name);
      continue;
    }

    if (equals !== -1) {
      const value = body.slice(equals + 1);
      if (value.length === 0) throw new UsageError(`Option '--${name}' requires a value.`);
      values.set(name, value);
      continue;
    }

    const next = argv[index + 1];
    if (next === undefined || next === "--" || next.startsWith("--")) {
      throw new UsageError(`Option '--${name}' requires a value.`);
    }
    values.set(name, next);
    index += 1;
  }

  return { positionals, values, switches };
}

export function requireValue(args: ParsedArgs, name: string): string {
  const value = args.values.get(name);
  if (value === undefined || value.trim().length === 0) {
    throw new UsageError(`Missing required option '--${name}'.`);
  }
  return value.trim();
}

export function optionalValue(args: ParsedArgs, name: string): string | undefined {
  const value = args.values.get(name);
  return value === undefined ? undefined : value.trim();
}

export function parsePositiveInteger(raw: string, label: string): number {
  if (!/^\d+$/.test(raw)) throw new UsageError(`${label} must be a positive integer.`);
  const value = Number.parseInt(raw, 10);
  if (!Number.isSafeInteger(value) || value < 1) throw new UsageError(`${label} must be a positive integer.`);
  return value;
}
