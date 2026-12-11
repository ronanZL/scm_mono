// One-shot local probe. Exit 2 indicates operational attention; sends no notifications.
import pg from "pg";
import { localUrl } from "./p6-audit.mjs";
localUrl(process.env.DATABASE_URL);
const result = {
  checkedAt: new Date().toISOString(),
  mode: "LOCAL_PROBE",
  alerts: [],
  blockedAcceptance: ["REAL_POS", "R04", "EXTERNAL_AI"],
  productionReady: false,
};
try {
  const start = performance.now();
  const response = await fetch("http://127.0.0.1:3001/api/v1/health", {
    signal: AbortSignal.timeout(5000),
  });
  result.apiLatencyMs = Math.round(performance.now() - start);
  if (!response.ok)
    result.alerts.push({ code: "API_UNHEALTHY", status: response.status });
  else result.api = await response.json();
} catch {
  result.alerts.push({ code: "API_UNREACHABLE" });
}
const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 5000,
});
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const checks = {
    unresolvedPosEvents: `SELECT count(*) FROM "PosEvent" WHERE status IN ('REJECTED','CONFLICT')`,
    failedPosLines: `SELECT count(*) FROM "PosLine" WHERE error IS NOT NULL`,
    failedShipments: `SELECT count(*) FROM "ProcurementShipment" WHERE error IS NOT NULL`,
    blockedInventory: `SELECT count(*) FROM "InventoryDocument" WHERE status='BLOCKED'`,
  };
  result.counts = {};
  for (const [key, sql] of Object.entries(checks)) {
    const count = Number((await client.query(sql)).rows[0].count);
    result.counts[key] = count;
    if (count > 0) result.alerts.push({ code: key, count });
  }
  await client.query("COMMIT");
} catch {
  result.alerts.push({ code: "DATABASE_PROBE_FAILED" });
} finally {
  await client.end();
}
result.ok = result.alerts.length === 0;
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 2;
