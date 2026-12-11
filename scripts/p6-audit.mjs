// Read-only diagnostics for the project-local database. No business row content is printed.
import pg from "pg";
import { createHash } from "node:crypto";
import { readFile, readdir, lstat } from "node:fs/promises";
import { resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const require = createRequire(import.meta.url);
export const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
export function localUrl(raw, ports = ["55432"]) {
  const url = new URL(raw || "");
  if (
    process.env.NODE_ENV === "production" ||
    url.hostname !== "127.0.0.1" ||
    !ports.includes(url.port) ||
    !["/scm_dev", "/scm_test"].includes(url.pathname)
  )
    throw new Error("Project-local dev/test database only");
  return url;
}
export async function fingerprints(client) {
  const tables = (
    await client.query(
      "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
    )
  ).rows;
  const result = {};
  for (const { tablename } of tables) {
    const rows = (
      await client.query(
        `SELECT row_to_json(t)::text AS row FROM public.${quote(tablename)} t ORDER BY row_to_json(t)::text COLLATE "C"`,
      )
    ).rows;
    const hash = createHash("sha256");
    for (const r of rows) hash.update(r.row + "\n");
    result[tablename] = { count: rows.length, sha256: hash.digest("hex") };
  }
  return result;
}
export async function attachmentAudit(client, storage) {
  const rows = (
    await client.query(
      'SELECT id,"storageKey",size,sha256 FROM "Attachment" ORDER BY id',
    )
  ).rows;
  const issues = [];
  const keys = new Set();
  for (const row of rows) {
    if (
      basename(row.storageKey) !== row.storageKey ||
      !/^[a-zA-Z0-9_-]+$/.test(row.storageKey)
    ) {
      issues.push({ id: row.id, code: "UNSAFE_STORAGE_KEY" });
      continue;
    }
    keys.add(row.storageKey);
    try {
      const path = resolve(storage, row.storageKey),
        stat = await lstat(path);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("FILE_TYPE");
      const bytes = await readFile(path);
      if (bytes.length !== row.size || sha(bytes) !== row.sha256)
        issues.push({ id: row.id, code: "HASH_OR_SIZE_MISMATCH" });
    } catch {
      issues.push({ id: row.id, code: "MISSING_OR_UNREADABLE_FILE" });
    }
  }
  let files = [];
  try {
    files = await readdir(storage);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return {
    references: rows.length,
    issues,
    unreferencedFiles: files.filter((f) => !keys.has(f)).length,
  };
}
export async function audit(client, storage) {
  const count = async (sql) => Number((await client.query(sql)).rows[0].count);
  const checks = {
    inventoryLedgerMismatch: await count(
      `SELECT count(*) FROM "InventoryLayer" l LEFT JOIN (SELECT "layerId",sum(quantity) q,sum(cost) c FROM "InventoryEntry" GROUP BY "layerId") e ON e."layerId"=l.id WHERE l.remaining<>coalesce(e.q,0) OR l."remainingCost"<>coalesce(e.c,0)`,
    ),
    negativeInventory: await count(
      'SELECT count(*) FROM "InventoryLayer" WHERE remaining<0 OR "remainingCost"<0',
    ),
    orderReservationMismatch: await count(
      `SELECT count(*) FROM "ProcurementOrder" o LEFT JOIN (SELECT "orderId",sum("reservedDelta") r FROM "OrderBudgetEvent" GROUP BY "orderId") e ON e."orderId"=o.id WHERE o.reserved<>coalesce(e.r,0)`,
    ),
    grantScopeMismatch: await count(
      `SELECT count(*) FROM "Grant" g JOIN "User" u ON u.id=g."userId" JOIN "Role" r ON r.id=g."roleId" JOIN "Store" s ON s.id=g."storeId" WHERE g."tenantId"<>u."tenantId" OR g."tenantId"<>r."tenantId" OR g."tenantId"<>s."tenantId"`,
    ),
    invalidCapabilities: 0,
  };
  const { CAPABILITIES } = require("../apps/api/dist/src/auth.js");
  const roles = (await client.query('SELECT capabilities FROM "Role"')).rows;
  checks.invalidCapabilities = roles.reduce(
    (sum, r) =>
      sum + r.capabilities.filter((c) => !CAPABILITIES.includes(c)).length,
    0,
  );
  const migrations = (
    await client.query(
      'SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations" ORDER BY migration_name',
    )
  ).rows;
  const migrationIssues = [];
  const folders = (
    await readdir(resolve(root, "apps/api/prisma/migrations"), {
      withFileTypes: true,
    })
  )
    .filter((f) => f.isDirectory())
    .map((f) => f.name)
    .sort();
  for (const name of folders) {
    const applied = migrations.filter(
      (m) => m.migration_name === name && m.finished_at && !m.rolled_back_at,
    );
    if (
      applied.length !== 1 ||
      applied[0].checksum !==
        sha(
          await readFile(
            resolve(root, "apps/api/prisma/migrations", name, "migration.sql"),
          ),
        )
    )
      migrationIssues.push(name);
  }
  for (const m of migrations)
    if (!folders.includes(m.migration_name))
      migrationIssues.push("UNKNOWN:" + m.migration_name);
  const attachments = await attachmentAudit(client, storage);
  return {
    checkedAt: new Date().toISOString(),
    mode: "LOCAL_READ_ONLY",
    checks,
    rolesChecked: roles.length,
    migrationsChecked: folders.length,
    migrationIssues,
    attachments,
    passed:
      Object.values(checks).every((v) => v === 0) &&
      migrationIssues.length === 0 &&
      attachments.issues.length === 0,
    realPosIntegrationVerified: false,
    thousandModelEnabled: false,
    externalAIValidated: false,
    productionReady: false,
  };
}
if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  localUrl(process.env.DATABASE_URL);
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    const result = await audit(
      client,
      resolve(
        root,
        "apps/api",
        process.env.STORAGE_DIR || "../../.local/uploads",
      ),
    );
    await client.query("COMMIT");
    console.log(JSON.stringify(result, null, 2));
    if (!result.passed) process.exitCode = 1;
  } finally {
    await client.end();
  }
}
