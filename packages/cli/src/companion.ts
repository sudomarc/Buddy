import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { configDir } from "./config/paths.js";
import {
  appendJournal, daemonStatus, formatStatus, generateBrief, readJournal, readTasks, writeTasks,
} from "./presence.js";
import { listMemories, remember, searchMemories } from "./memory.js";
import { formatMissionList, planMission, readMissions, runMissionBackground } from "./missions.js";

/**
 * Palier 6 — Phone and continuity.
 *
 * An installable low-data web companion (PWA) served by Buddy itself:
 * explicit device pairing with a one-time code, per-device token (hashed
 * at rest, revocable), approvals from the phone, notifications queue with
 * per-type settings, offline operation queue synced idempotently when
 * the network returns, same tasks/memory/missions as the PC. HTTPS when
 * a certificate is provided; otherwise LAN-only with a clear warning.
 */

export interface Device {
  id: string;
  name: string;
  tokenHash: string;
  pairedAt: string;
  revoked?: boolean;
}

export interface Approval {
  id: string;
  action: string;
  status: "pending" | "approved" | "refused";
  createdAt: string;
  decidedAt?: string;
  decidedBy?: string;
}

export interface NotificationItem {
  id: string;
  type: "result" | "decision" | "alert";
  text: string;
  at: string;
  read?: boolean;
}

interface CompanionState {
  devices: Device[];
  approvals: Approval[];
  notifications: NotificationItem[];
  notificationSettings: Record<string, boolean>;
  syncedOps: string[];
  pairingCode?: { codeHash: string; expiresAt: string };
}

const EMPTY: CompanionState = {
  devices: [], approvals: [], notifications: [],
  notificationSettings: { result: true, decision: true, alert: true },
  syncedOps: [],
};

export function companionPath(env = process.env): string {
  return join(configDir(env), "companion.json");
}

export async function readCompanion(env = process.env): Promise<CompanionState> {
  try {
    return { ...EMPTY, ...(JSON.parse(await readFile(companionPath(env), "utf8")) as CompanionState) };
  } catch {
    return structuredClone(EMPTY);
  }
}

export async function writeCompanion(state: CompanionState, env = process.env): Promise<void> {
  await mkdir(configDir(env), { recursive: true });
  await writeFile(companionPath(env), JSON.stringify(state, null, 2) + "\n", { mode: 0o600 });
}

function hash(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export async function createPairingCode(env = process.env): Promise<string> {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const state = await readCompanion(env);
  state.pairingCode = { codeHash: hash(code), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() };
  await writeCompanion(state, env);
  await appendJournal({ action: "companion pairing code", result: "created, valid 10 minutes" }, env);
  return code;
}

export async function pairDevice(name: string, code: string, env = process.env): Promise<{ device: Device; token: string }> {
  const state = await readCompanion(env);
  if (!state.pairingCode || Date.parse(state.pairingCode.expiresAt) < Date.now()) {
    throw new Error("Pairing code expired. Create a new one: buddy companion pair");
  }
  const given = Buffer.from(hash(code));
  const expected = Buffer.from(state.pairingCode.codeHash);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    throw new Error("Wrong pairing code.");
  }
  const token = randomBytes(32).toString("base64url");
  const device: Device = {
    id: `dev-${Date.now().toString(36)}`,
    name: name || "phone",
    tokenHash: hash(token),
    pairedAt: new Date().toISOString(),
  };
  state.devices.push(device);
  state.pairingCode = undefined;
  await writeCompanion(state, env);
  await appendJournal({ action: "companion pair", result: device.name, proof: device.id }, env);
  return { device, token };
}

export async function revokeDevice(id: string, env = process.env): Promise<void> {
  const state = await readCompanion(env);
  const device = state.devices.find((d) => d.id === id);
  if (!device) throw new Error(`No device '${id}'.`);
  device.revoked = true;
  await writeCompanion(state, env);
  await appendJournal({ action: "companion revoke", result: device.name, proof: id }, env);
}

export async function authenticate(token: string | undefined, env = process.env): Promise<Device | undefined> {
  if (!token) return undefined;
  const state = await readCompanion(env);
  return state.devices.find((d) => !d.revoked && d.tokenHash === hash(token));
}

export async function requestApproval(action: string, env = process.env): Promise<Approval> {
  const state = await readCompanion(env);
  const approval: Approval = {
    id: `appr-${Date.now().toString(36)}`,
    action, status: "pending", createdAt: new Date().toISOString(),
  };
  state.approvals.push(approval);
  if (state.notificationSettings.decision) {
    state.notifications.push({
      id: `n-${Date.now().toString(36)}`, type: "decision",
      text: `Decision needed: ${action}`, at: approval.createdAt,
    });
  }
  await writeCompanion(state, env);
  await appendJournal({ action: "approval requested", result: action, proof: approval.id }, env);
  return approval;
}

export async function decideApproval(
  id: string, decision: "approved" | "refused", by: string, env = process.env,
): Promise<Approval> {
  const state = await readCompanion(env);
  const approval = state.approvals.find((a) => a.id === id);
  if (!approval) throw new Error(`No approval '${id}'.`);
  if (approval.status !== "pending") throw new Error(`Approval already ${approval.status}.`);
  approval.status = decision;
  approval.decidedAt = new Date().toISOString();
  approval.decidedBy = by;
  await writeCompanion(state, env);
  await appendJournal({ action: "approval decided", result: `${decision} by ${by}: ${approval.action}`, proof: id }, env);
  return approval;
}

export async function notify(type: NotificationItem["type"], text: string, env = process.env): Promise<boolean> {
  const state = await readCompanion(env);
  if (!state.notificationSettings[type]) return false;
  state.notifications.push({ id: `n-${Date.now().toString(36)}`, type, text, at: new Date().toISOString() });
  await writeCompanion(state, env);
  return true;
}

/** Offline queue sync: operations carry client ids, applied once. */
export async function syncOps(
  ops: Array<{ id: string; type: string; payload: Record<string, unknown> }>,
  env = process.env,
): Promise<{ applied: string[]; skipped: string[] }> {
  const state = await readCompanion(env);
  const applied: string[] = [];
  const skipped: string[] = [];
  for (const op of ops) {
    if (state.syncedOps.includes(op.id)) { skipped.push(op.id); continue; }
    if (op.type === "task-add" && typeof op.payload.title === "string") {
      const tasks = await readTasks(env);
      tasks.push({ id: op.id, title: op.payload.title, done: false, createdAt: new Date().toISOString() });
      await writeTasks(tasks, env);
    } else if (op.type === "memory-add" && typeof op.payload.content === "string") {
      await remember(op.payload.content, "fact", "phone", env);
    } else if (op.type === "approval-decide" && typeof op.payload.approvalId === "string") {
      await decideApproval(
        op.payload.approvalId,
        op.payload.decision === "approved" ? "approved" : "refused",
        "phone-offline", env,
      ).catch(() => undefined);
    }
    state.syncedOps.push(op.id);
    applied.push(op.id);
  }
  await writeCompanion(state, env);
  await appendJournal({ action: "companion sync", result: `${applied.length} applied, ${skipped.length} duplicate(s) skipped` }, env);
  return { applied, skipped };
}

const PWA_HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<link rel="manifest" href="/manifest.json"><title>Buddy</title>
<style>body{font-family:system-ui;margin:16px;background:#0b1220;color:#e8eefc}button,input{font-size:16px;padding:10px;margin:4px 0;width:100%}pre{white-space:pre-wrap;background:#131c30;padding:12px;border-radius:8px}</style></head>
<body><h1>Buddy</h1>
<input id="code" placeholder="Code d'appairage" inputmode="numeric">
<button onclick="pair()">Appairer ce téléphone</button>
<button onclick="load('/api/status')">État</button>
<button onclick="load('/api/brief')">Brief</button>
<button onclick="load('/api/missions')">Missions</button>
<button onclick="load('/api/approvals')">Approbations</button>
<input id="task" placeholder="Nouvelle tâche (file hors ligne si besoin)">
<button onclick="addTask()">Ajouter</button>
<pre id="out">Prêt.</pre>
<script>
const out=document.getElementById('out');
const token=()=>localStorage.getItem('buddy-token')||'';
async function pair(){const r=await fetch('/api/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'phone',code:document.getElementById('code').value})});const d=await r.json();if(d.token){localStorage.setItem('buddy-token',d.token);out.textContent='Appairé.'}else out.textContent=JSON.stringify(d)}
async function load(path){try{const r=await fetch(path,{headers:{Authorization:'Bearer '+token()}});out.textContent=await r.text()}catch(e){out.textContent='Hors ligne.'}}
async function addTask(){const title=document.getElementById('task').value;const op={id:'op-'+Date.now(),type:'task-add',payload:{title}};
try{const r=await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify({ops:[op]})});out.textContent=await r.text()}
catch(e){const q=JSON.parse(localStorage.getItem('buddy-queue')||'[]');q.push(op);localStorage.setItem('buddy-queue',JSON.stringify(q));out.textContent='Hors ligne : tâche en file, synchro au retour du réseau.'}}
window.addEventListener('online',async()=>{const q=JSON.parse(localStorage.getItem('buddy-queue')||'[]');if(!q.length)return;await fetch('/api/sync',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token()},body:JSON.stringify({ops:q})});localStorage.removeItem('buddy-queue');out.textContent='File hors ligne synchronisée.'});
</script></body></html>`;

function send(res: ServerResponse, status: number, body: string, type = "text/plain"): void {
  res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store" });
  res.end(body);
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
}

export function createCompanionServer(env = process.env): Server {
  return createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      if (url.pathname === "/") return send(res, 200, PWA_HTML, "text/html");
      if (url.pathname === "/manifest.json") {
        return send(res, 200, JSON.stringify({
          name: "Buddy", short_name: "Buddy", start_url: "/", display: "standalone",
          background_color: "#0b1220", theme_color: "#0b1220", icons: [],
        }), "application/json");
      }
      if (url.pathname === "/api/pair" && req.method === "POST") {
        const body = await readBody(req);
        const { device, token } = await pairDevice(String(body.name ?? "phone"), String(body.code ?? ""), env);
        return send(res, 200, JSON.stringify({ deviceId: device.id, token }), "application/json");
      }
      const auth = req.headers.authorization?.replace(/^Bearer\s+/i, "");
      const device = await authenticate(auth, env);
      if (!device) return send(res, 401, JSON.stringify({ error: "pair this device first" }), "application/json");

      if (url.pathname === "/api/status") return send(res, 200, formatStatus(await daemonStatus(env)));
      if (url.pathname === "/api/brief") return send(res, 200, await generateBrief(env));
      if (url.pathname === "/api/tasks") {
        const tasks = await readTasks(env);
        return send(res, 200, JSON.stringify(tasks.filter((t) => !t.done)), "application/json");
      }
      if (url.pathname === "/api/memory") {
        const q = url.searchParams.get("q") ?? "";
        const items = q ? await searchMemories(q, 10, env) : await listMemories(undefined, env);
        return send(res, 200, JSON.stringify(items), "application/json");
      }
      if (url.pathname === "/api/missions" && req.method === "GET") {
        return send(res, 200, formatMissionList(await readMissions(env)));
      }
      if (url.pathname === "/api/missions" && req.method === "POST") {
        const body = await readBody(req);
        const mission = await planMission(
          String(body.goal ?? "Mission from phone"),
          Array.isArray(body.steps) ? body.steps.map(String) : ["analyze"],
          {}, env,
        );
        const pid = await runMissionBackground(mission.id, env);
        await notify("result", `Mission started from phone: ${mission.goal}`, env);
        return send(res, 200, JSON.stringify({ missionId: mission.id, workerPid: pid }), "application/json");
      }
      if (url.pathname === "/api/approvals" && req.method === "GET") {
        const state = await readCompanion(env);
        return send(res, 200, JSON.stringify(state.approvals.filter((a) => a.status === "pending")), "application/json");
      }
      if (url.pathname === "/api/approvals/decide" && req.method === "POST") {
        const body = await readBody(req);
        const approval = await decideApproval(
          String(body.id ?? ""),
          body.decision === "approved" ? "approved" : "refused",
          device.name, env,
        );
        return send(res, 200, JSON.stringify(approval), "application/json");
      }
      if (url.pathname === "/api/notifications") {
        const state = await readCompanion(env);
        return send(res, 200, JSON.stringify(state.notifications.slice(-20)), "application/json");
      }
      if (url.pathname === "/api/journal") {
        return send(res, 200, JSON.stringify(await readJournal(20, env)), "application/json");
      }
      if (url.pathname === "/api/sync" && req.method === "POST") {
        const body = await readBody(req);
        const ops = Array.isArray(body.ops) ? body.ops as Array<{ id: string; type: string; payload: Record<string, unknown> }> : [];
        return send(res, 200, JSON.stringify(await syncOps(ops, env)), "application/json");
      }
      return send(res, 404, JSON.stringify({ error: "not found" }), "application/json");
    } catch (error) {
      return send(res, 400, JSON.stringify({ error: error instanceof Error ? error.message : String(error) }), "application/json");
    }
  });
}

export async function serveCompanion(
  options: { port?: number; host?: string; certPath?: string; keyPath?: string },
  env = process.env,
): Promise<Server> {
  const port = options.port ?? 9940;
  const host = options.host ?? "127.0.0.1";
  let server: Server;
  if (options.certPath && options.keyPath) {
    const [cert, key] = await Promise.all([readFile(options.certPath), readFile(options.keyPath)]);
    server = createHttpsServer({ cert, key }, createCompanionServer(env).listeners("request")[0] as never);
  } else {
    server = createCompanionServer(env);
  }
  await new Promise<void>((resolve) => server.listen(port, host, resolve));
  await appendJournal({
    action: "companion serve",
    result: `${options.certPath ? "https" : "http (LAN/local only, use HTTPS cert for transit encryption)"} ${host}:${port}`,
  }, env);
  return server;
}
