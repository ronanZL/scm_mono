import EmbeddedPostgres from "embedded-postgres";
import { mkdir, readFile, writeFile, access } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const local = resolve(root, ".local");
await mkdir(local, { recursive: true });
let secrets;
try {
  secrets = JSON.parse(await readFile(resolve(local, "database.json"), "utf8"));
} catch (e) {
  if (e.code !== "ENOENT") throw e;
  secrets = {
    admin: randomBytes(32).toString("hex"),
    app: randomBytes(32).toString("hex"),
  };
  await writeFile(resolve(local, "database.json"), JSON.stringify(secrets), {
    flag: "wx",
    mode: 0o600,
  });
}
const databaseDir = resolve(local, "postgres");
const cluster = new EmbeddedPostgres({
  databaseDir,
  user: "scm_admin",
  password: secrets.admin,
  port: 55432,
  persistent: true,
  authMethod: "scram-sha-256",
  postgresFlags: ["-h", "127.0.0.1"],
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
  onLog: () => {},
  onError: () => {},
});
try {
  await access(resolve(databaseDir, "PG_VERSION"));
} catch {
  await cluster.initialise();
}
await cluster.start();
const client = cluster.getPgClient("postgres", "127.0.0.1");
await client.connect();
if (
  !(await client.query("SELECT 1 FROM pg_roles WHERE rolname='scm_app'"))
    .rowCount
)
  await client.query(
    "CREATE ROLE scm_app LOGIN PASSWORD '" +
      secrets.app +
      "' NOSUPERUSER NOCREATEDB NOCREATEROLE",
  );
for (const name of ["scm_dev", "scm_test"]) {
  if (
    !(await client.query("SELECT 1 FROM pg_database WHERE datname=$1", [name]))
      .rowCount
  )
    await client.query("CREATE DATABASE " + name + " OWNER scm_app");
  const env =
    "DATABASE_URL=postgresql://scm_app:" +
    secrets.app +
    "@127.0.0.1:55432/" +
    name +
    "?schema=public\nPORT=3001\nAPP_ORIGIN=http://127.0.0.1:5173\nSESSION_SECURE=false\nSTORAGE_DIR=../../.local/" +
    (name === "scm_test" ? "test-uploads" : "uploads") +
    "\nALLOW_INTEGRATION_TESTS=" +
    (name === "scm_test") +
    "\n";
  const envPath = resolve(
    root,
    "apps/api",
    name === "scm_test" ? ".env.test" : ".env",
  );
  try {
    await writeFile(envPath, env, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
  }
}
await client.end();
console.log(
  "Project PostgreSQL ready at 127.0.0.1:55432 (scm_dev / scm_test). Credentials stay in ignored .local and .env files. Ctrl+C stops the server; data is retained.",
);
await new Promise(() => {});
