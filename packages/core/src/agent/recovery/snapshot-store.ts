import { randomUUID } from "node:crypto";
import { open, mkdir, readFile, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import type { OperationState } from "./types.js";
const LOCK_TIMEOUT_MS = 10_000;
const STALE_LOCK_MS = 120_000;
function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as NodeJS.ErrnoException).code) : undefined;
}
export async function readOperationSnapshot(filePath: string): Promise<OperationState[]> {
  try {
    const parsed: unknown = JSON.parse(await readFile(filePath, "utf8"));
    if (!Array.isArray(parsed)) throw new TypeError("Operation store snapshot must contain a JSON array.");
    return parsed as OperationState[];
  } catch (error) {
    if (errorCode(error) === "ENOENT") return [];
    throw error;
  }
}
export async function updateOperationSnapshot(
  filePath: string, update: (current: OperationState[]) => OperationState[],
): Promise<OperationState[]> {
  await mkdir(dirname(filePath), { recursive: true, mode: 0o700 });
  const lockPath = filePath + ".lock";
  const lockId = randomUUID();
  const deadline = Date.now() + LOCK_TIMEOUT_MS;
  let lockHandle: Awaited<ReturnType<typeof open>> | undefined;
  while (!lockHandle) {
    try {
      lockHandle = await open(lockPath, "wx", 0o600);
      await lockHandle.writeFile(lockId, "utf8");
      await lockHandle.sync();
    } catch (error) {
      await lockHandle?.close().catch(() => undefined);
      lockHandle = undefined;
      if (errorCode(error) !== "EEXIST") throw error;
      try {
        const info = await stat(lockPath);
        if (Date.now() - info.mtimeMs > STALE_LOCK_MS) {
          await rm(lockPath, { force: true });
          continue;
        }
      } catch (statError) {
        if (errorCode(statError) !== "ENOENT") throw statError;
      }
      if (Date.now() >= deadline) throw new Error("Timed out waiting for the operation store lock.");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
  const temporaryPath = filePath + "." + process.pid + "." + lockId + ".tmp";
  try {
    const next = update(await readOperationSnapshot(filePath));
    const temporary = await open(temporaryPath, "wx", 0o600);
    try {
      await temporary.writeFile(JSON.stringify(next, null, 2), "utf8");
      await temporary.sync();
    } finally { await temporary.close(); }
    await rename(temporaryPath, filePath);
    return next;
  } finally {
    await rm(temporaryPath, { force: true });
    await lockHandle.close();
    try {
      if (await readFile(lockPath, "utf8") === lockId) await rm(lockPath, { force: true });
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }
}
