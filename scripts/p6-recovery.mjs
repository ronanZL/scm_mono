// Offline physical backup/restore rehearsal for this project's dedicated cluster.
// Original files are never replaced. Restore uses a separate directory and port.
import pg from "pg";
import { spawn, fork } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  readdir,
  lstat,
  copyFile,
} from "node:fs/promises";
import { resolve, relative, isAbsolute } from "node:path";
import { fileURLToPath } from "node:url";
import { audit, fingerprints, sha, localUrl } from "./p6-audit.mjs";
const root = resolve(fileURLToPath(new URL("..", import.meta.url))),
  local = resolve(root, ".local");
localUrl(process.env.DATABASE_URL);
if(new URL(process.env.DATABASE_URL).pathname!=="/scm_dev" || resolve(root,"apps/api",process.env.STORAGE_DIR||"../../.local/uploads")!==resolve(local,"uploads"))throw new Error("Recovery requires the project-default scm_dev and upload paths");
if (process.platform !== "win32")
  throw new Error(
    "This rehearsal launcher currently supports the project Windows cluster only",
  );
const ctl = resolve(
  root,
  "node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe",
);
const original = resolve(local, "postgres"),
  run = resolve(local, "p6-recovery", randomUUID());
const backup = resolve(run, "backup"),
  restored = resolve(run, "restore");
const credentials = JSON.parse(
  await readFile(resolve(local, "database.json"), "utf8"),
);
function connection(database, port = 55432) {
  return new pg.Client({
    host: "127.0.0.1",
    port,
    user: "scm_admin",
    password: credentials.admin,
    database,
    connectionTimeoutMillis: 5000,
  });
}
function runTool(args) {
  return new Promise((ok, no) => {
    const child = spawn(ctl, args, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (b) => (output += b));
    child.stderr.on("data", (b) => (output += b));
    child.on("error", no);
    child.on("exit", (code) => {
      child.stdout.destroy();
      child.stderr.destroy();
      code === 0
        ? ok()
        : no(new Error("pg_ctl failed: " + output.slice(-1500)));
    });
  });
}
async function tree(path) {
  const result = [];
  async function walk(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = resolve(dir, entry.name),
        stat = await lstat(full);
      if (stat.isSymbolicLink())
        throw new Error(
          "External/symbolic storage is not supported by this local rehearsal",
        );
      if (stat.isDirectory()) await walk(full);
      else if (stat.isFile())
        result.push({
          path: relative(path, full).replaceAll("\\", "/"),
          size: stat.size,
          sha256: sha(await readFile(full)),
        });
      else throw new Error("Unsupported backup file");
    }
  }
  await walk(path);
  return result.sort((a, b) => a.path.localeCompare(b.path));
}
async function copyTree(from, to) {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const src = resolve(from, entry.name),
      dst = resolve(to, entry.name),
      stat = await lstat(src);
    if (stat.isSymbolicLink()) throw new Error("No symlinks in backup");
    if (stat.isDirectory()) await copyTree(src, dst);
    else if (stat.isFile()) await copyFile(src, dst);
    else throw new Error("Unsupported file");
  }
}
async function digestDatabase(name, port) {
  const c = connection(name, port);
  try {
    await c.connect();
    return await fingerprints(c);
  } finally {
    await c.end();
  }
}
const report = {
  startedAt: new Date().toISOString(),
  mode: "OFFLINE_LOCAL_PHYSICAL_RESTORE",
  originalPreserved: true,
  productionReady: false,
  databases: {},
  checks: [],
};
let originalStopped = false,
  cloneStarted = false,
  smoke;
await mkdir(run, { recursive: true });
try {
  // An active API or test runner means the caller has not entered maintenance.
  const admin = connection("postgres");
  try {
    await admin.connect();
    const dir = (await admin.query("SHOW data_directory")).rows[0]
      .data_directory;
    if (resolve(dir) !== original)
      throw new Error("Port 55432 is not the expected project cluster");
    const active = (
      await admin.query(
        "SELECT count(*) FROM pg_stat_activity WHERE backend_type='client backend' AND pid<>pg_backend_pid()",
      )
    ).rows[0].count;
    if (Number(active) !== 0)
      throw new Error(
        "Stop the local API and tests before this offline rehearsal",
      );
  } finally {
    await admin.end();
  }
  for (const name of ["scm_dev", "scm_test"])
    report.databases[name] = { before: await digestDatabase(name, 55432) };
  await runTool(["-D", original, "-m", "fast", "-w", "stop"]);
  originalStopped = true;
  await copyTree(original, resolve(backup, "cluster"));
  for (const name of ["uploads", "test-uploads"]) {
    await mkdir(resolve(local, name), { recursive: true });
    await copyTree(resolve(local, name), resolve(backup, name));
  }
  const manifest = await tree(backup);
  await writeFile(
    resolve(run, "manifest.json"),
    JSON.stringify(
      { format: 1, serverMajor: 17, sourcePort: 55432, files: manifest },
      null,
      2,
    ),
    { mode: 0o600, flag: "wx" },
  );
  await copyTree(backup, restored);
  if (JSON.stringify(await tree(restored)) !== JSON.stringify(manifest))
    throw new Error("Restored files do not match the backup manifest");
  report.checks.push("physical-files-and-upload-hashes-match");
  // A manifest traversal or accidental destination change must never target original.
  const rel = relative(run, restored);
  if (!rel || rel.startsWith("..") || isAbsolute(rel))
    throw new Error("Invalid restore directory");
  await runTool([
    "-D",
    resolve(restored, "cluster"),
    "-o",
    "-h 127.0.0.1 -p 55433",
    "-l",
    resolve(run, "restore-postgres.log"),
    "-w",
    "start",
  ]);
  cloneStarted = true;
  for (const name of ["scm_dev", "scm_test"]) {
    const after = await digestDatabase(name, 55433);
    report.databases[name].after = after;
    if (JSON.stringify(after) !== JSON.stringify(report.databases[name].before))
      throw new Error("Database contents differ after restore: " + name);
    const c = connection(name, 55433);
    try {
      await c.connect();
      report.databases[name].audit = await audit(
        c,
        resolve(restored, name === "scm_dev" ? "uploads" : "test-uploads"),
      );
    } finally {
      await c.end();
    }
  }
  report.checks.push("all-public-table-counts-and-hashes-match");
  // Only use our disposable synthetic identity; never log in as the real owner.
  const state = JSON.parse(
    await readFile(resolve(local, "p5-demo.json"), "utf8"),
  );
  const check = connection("scm_dev", 55433);
  try {
    await check.connect();
    const tenant = (
      await check.query('SELECT name FROM "Tenant" WHERE id=$1', [
        state.tenantId,
      ])
    ).rows[0];
    if (
      tenant?.name !== state.tenantName ||
      !tenant.name.startsWith("P5 synthetic demo ")
    )
      throw new Error("Synthetic restore identity mismatch");
  } finally {
    await check.end();
  }
  const cloneUrl = new URL(process.env.DATABASE_URL);
  cloneUrl.port = "55433";
  smoke = fork(resolve(root, "scripts/p6-restored-api.cjs"), [], {
    windowsHide: true,
    env: {
      ...process.env,
      DATABASE_URL: cloneUrl.href,
      STORAGE_DIR: resolve(restored, "uploads"),
    },
    stdio: ["ignore", "ignore", "ignore", "ipc"],
  });
  const address = await new Promise((ok, no) => {
    const timer = setTimeout(
      () => no(new Error("Restored API startup timeout")),
      10000,
    );
    smoke.once("message", (m) => {
      clearTimeout(timer);
      ok(m.url);
    });
    smoke.once("exit", () => {
      clearTimeout(timer);
      no(new Error("Restored API exited"));
    });
  });
  const origin = process.env.APP_ORIGIN || "http://127.0.0.1:5173";
  const login = await fetch(address + "/api/v1/session/login", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ email: state.email, password: state.password }),
  });
  if (!login.ok) throw new Error("Restored application login failed");
  const cookie = login.headers.get("set-cookie").split(";")[0];
  const list = await fetch(
    address + "/api/v1/stores/" + state.storeId + "/attachments",
    { headers: { cookie } },
  );
  if (!list.ok) throw new Error("Restored attachment list failed");
  const files = (await list.json()).items;
  if (files.length < 1)
    throw new Error("No real attachment bytes in restore fixture");
  for (const file of files) {
    const response = await fetch(
      address + "/api/v1/stores/" + state.storeId + "/attachments/" + file.id,
      { headers: { cookie } },
    );
    if (!response.ok) throw new Error("Restored attachment download failed");
    const bytes = Buffer.from(await response.arrayBuffer());
    const db = connection("scm_dev", 55433);
    try {
      await db.connect();
      const row = (
        await db.query('SELECT sha256,size FROM "Attachment" WHERE id=$1', [
          file.id,
        ])
      ).rows[0];
      if (row.sha256 !== sha(bytes) || row.size !== bytes.length)
        throw new Error("Restored application download hash mismatch");
    } finally {
      await db.end();
    }
  }
  report.checks.push("restored-api-login-and-authorized-attachment-download");
  report.restoredDownloads = files.length;
  report.restoreVerified = true;
  report.dataAuditPassed = Object.values(report.databases).every(
    (d) => d.audit.passed,
  );
} catch (e) {
  report.error = e.message;
  process.exitCode = 1;
} finally {
  if (smoke && smoke.exitCode === null && smoke.signalCode === null) {
    const exited = once(smoke, "exit");
    smoke.kill("SIGKILL");
    await exited;
  }
  if (cloneStarted) {
    try {
      await runTool([
        "-D",
        resolve(restored, "cluster"),
        "-m",
        "fast",
        "-w",
        "stop",
      ]);
      report.cloneStopped = true;
    } catch (e) {
      report.cloneStopError = e.message;
      process.exitCode = 1;
    }
  }
  if (originalStopped) {
    try {
      await runTool([
        "-D",
        original,
        "-o",
        "-h 127.0.0.1 -p 55432",
        "-l",
        resolve(local, "p6-postgres.log"),
        "-w",
        "start",
      ]);
      report.originalRestarted = true;
    } catch (e) {
      report.restartError = e.message;
      process.exitCode = 1;
    }
  }
  report.finishedAt = new Date().toISOString();
  report.elapsedMs =
    Date.parse(report.finishedAt) - Date.parse(report.startedAt);
  await writeFile(
    resolve(run, "report.json"),
    JSON.stringify(report, null, 2),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify(
      {
        report: relative(root, resolve(run, "report.json")),
        restoreVerified: report.restoreVerified || false,
        dataAuditPassed: report.dataAuditPassed || false,
        checks: report.checks,
        error: report.error,
        originalRestarted: report.originalRestarted,
        cloneStopped: report.cloneStopped,
        elapsedMs: report.elapsedMs,
      },
      null,
      2,
    ),
  );
  if (!report.restoreVerified || !report.dataAuditPassed) process.exitCode = 1;
}
