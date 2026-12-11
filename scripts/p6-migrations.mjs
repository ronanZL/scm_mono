// Rehearse migration of a P2 partial return using ONLY a newly created database.
import pg from "pg";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  readFile,
  writeFile,
  readdir,
  mkdir,
  copyFile,
} from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { localUrl, fingerprints, quote } from "./p6-audit.mjs";
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
localUrl(process.env.DATABASE_URL);
const secrets = JSON.parse(
  await readFile(resolve(root, ".local/database.json"), "utf8"),
);
const name = "scm_p6_migration_" + randomUUID().replaceAll("-", ""),
  dir = resolve(root, ".local/p6-migrations", name),
  schema = resolve(dir, "schema.prisma");
const admin = new pg.Client({
  host: "127.0.0.1",
  port: 55432,
  user: "scm_admin",
  password: secrets.admin,
  database: "postgres",
});
const url = new URL(process.env.DATABASE_URL);
url.pathname = "/" + name;
let created = false,
  client;
const result = {
  mode: "DISPOSABLE_MIGRATION_REHEARSAL",
  database: name,
  checks: [],
  passed: false,
};
async function deploy() {
  await new Promise((ok, no) => {
    const child = spawn(
      process.execPath,
      [
        resolve(root, "node_modules/prisma/build/index.js"),
        "migrate",
        "deploy",
        "--schema",
        schema,
      ],
      {
        cwd: root,
        windowsHide: true,
        env: { ...process.env, DATABASE_URL: url.href },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let log = "";
    child.stdout.on("data", (b) => (log += b));
    child.stderr.on("data", (b) => (log += b));
    child.on("error", no);
    child.on("exit", (code) => {
      child.stdout.destroy();
      child.stderr.destroy();
      code === 0
        ? ok()
        : no(
            new Error(
              "Migration failed (credentials omitted); inspect schema and migration SQL",
            ),
          );
    });
  });
}
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${quote(name)} OWNER scm_app`);
  created = true;
  await mkdir(resolve(dir, "migrations"), { recursive: true });
  await copyFile(resolve(root, "apps/api/prisma/schema.prisma"), schema);
  await copyFile(
    resolve(root, "apps/api/prisma/migrations/migration_lock.toml"),
    resolve(dir, "migrations/migration_lock.toml"),
  );
  const folders = (
    await readdir(resolve(root, "apps/api/prisma/migrations"), {
      withFileTypes: true,
    })
  )
    .filter((f) => f.isDirectory())
    .map((f) => f.name)
    .sort();
  const add = async (names) => {
    for (const n of names) {
      await mkdir(resolve(dir, "migrations", n));
      await copyFile(
        resolve(root, "apps/api/prisma/migrations", n, "migration.sql"),
        resolve(dir, "migrations", n, "migration.sql"),
      );
    }
  };
  await add(folders.slice(0, 2));
  await deploy();
  result.checks.push("empty-database-to-P2");
  client = new pg.Client({ connectionString: url.href });
  await client.connect();
  await client.query(
    `INSERT INTO "Tenant"(id,name) VALUES('p6-t','SYNTHETIC MIGRATION');INSERT INTO "Store"(id,"tenantId",name) VALUES('p6-s','p6-t','SYNTHETIC');`,
  );
  for (const [id, kind] of [
    ["p6-wh", "warehouses"],
    ["p6-item", "items"],
    ["p6-supplier", "suppliers"],
  ])
    await client.query(
      'INSERT INTO "MasterRecord"(id,"tenantId","storeId",kind,code,data,"updatedAt") VALUES($1,\'p6-t\',\'p6-s\',$2,$1,\'{}\',now())',
      [id, kind],
    );
  await client.query(`INSERT INTO "Purchase"(id,"tenantId","storeId","supplierId","warehouseId","businessDate",currency,status,input,snapshot,payable,budget,cost) VALUES('p6-p','p6-t','p6-s','p6-supplier','p6-wh','2026-11-30','USD','POSTED','{}','{}',100,100,100);
    INSERT INTO "PurchaseLine"(id,"tenantId","storeId","purchaseId","itemId","warehouseId",quantity,"returnedQuantity","remainingQuantity",payable,budget,cost,"returnedPayable","returnedBudget","returnedCost",snapshot) VALUES('p6-line','p6-t','p6-s','p6-p','p6-item','p6-wh',10,2,8,100,100,100,20,20,20,'{}');
    INSERT INTO "PurchaseEvent"(id,"tenantId","storeId","purchaseId",kind,"businessDate",reason,details,"payableDelta","budgetDelta","costDelta") VALUES('p6-receipt','p6-t','p6-s','p6-p','RECEIPT','2026-11-30','synthetic','{}',100,100,100),('p6-return','p6-t','p6-s','p6-p','RETURN','2026-12-01','synthetic','{}',-20,-20,-20);
    INSERT INTO "StockMovement"(id,"tenantId","storeId","eventId","lineId","itemId","warehouseId",quantity,cost) VALUES('p6-stock-in','p6-t','p6-s','p6-receipt','p6-line','p6-item','p6-wh',10,100),('p6-stock-return','p6-t','p6-s','p6-return','p6-line','p6-item','p6-wh',-2,-20);`);
  const before = await fingerprints(client);
  await add(folders.slice(2));
  await deploy();
  const after = await fingerprints(client);
  for (const table of [
    "Tenant",
    "Store",
    "MasterRecord",
    "PurchaseLine",
    "StockMovement",
  ])
    assert.deepEqual(after[table], before[table]);
  const layer = (
    await client.query(
      'SELECT remaining::text,"remainingCost"::text FROM "InventoryLayer"',
    )
  ).rows;
  assert.deepEqual(layer, [
    { remaining: "8.000000", remainingCost: "80.000000" },
  ]);
  const ledger = (
    await client.query(
      'SELECT sum(quantity)::text q,sum(cost)::text c,count(*)::int n FROM "InventoryEntry"',
    )
  ).rows[0];
  assert.deepEqual(ledger, { q: "8.000000", c: "80.000000", n: 2 });
  const periods = (
    await client.query('SELECT DISTINCT "budgetMonth" FROM "PurchaseEvent"')
  ).rows;
  assert.deepEqual(periods, [{ budgetMonth: "2026-11" }]);
  result.checks.push(
    "partial-return-migrates-to-8-units-80-cost",
    "cross-month-return-keeps-original-budget-month",
    "existing-master-and-source-data-preserved",
  );
  await deploy();
  assert.deepEqual(await fingerprints(client), after);
  result.checks.push("repeat-deploy-does-not-duplicate-data");
  result.migrations = folders.length;
  result.passed = true;
} catch (e) {
  result.error = e.message;
  process.exitCode = 1;
} finally {
  if (client) await client.end();
  if (created) {
    if (!/^scm_p6_migration_[a-f0-9]{32}$/.test(name))
      throw new Error("Unsafe cleanup target");
    await admin.query(`DROP DATABASE ${quote(name)}`);
    result.disposableDatabaseRemoved = true;
  }
  await admin.end();
  await mkdir(dir, { recursive: true });
  await writeFile(
    resolve(dir, "report.json"),
    JSON.stringify(result, null, 2),
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify(
      { ...result, report: relative(root, resolve(dir, "report.json")) },
      null,
      2,
    ),
  );
}
