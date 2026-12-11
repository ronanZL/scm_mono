import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, unlink, rmdir, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { localUrl, attachmentAudit, sha } from "./p6-audit.mjs";
test("local tooling refuses production, remote hosts and unrelated databases", () => {
  for (const url of [
    "postgresql://u:p@example.com:55432/scm_dev",
    "postgresql://u:p@127.0.0.1:5432/scm_dev",
    "postgresql://u:p@127.0.0.1:55432/postgres",
  ])
    assert.throws(() => localUrl(url));
  assert.equal(
    localUrl("postgresql://u:p@127.0.0.1:55432/scm_dev").pathname,
    "/scm_dev",
  );
  const previous=process.env.NODE_ENV;
  try{process.env.NODE_ENV="production";assert.throws(()=>localUrl("postgresql://u:p@127.0.0.1:55432/scm_dev"));}
  finally{if(previous===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previous;}
});
test("attachment audit detects missing bytes, corruption and unsafe keys", async () => {
  await mkdir(".local", { recursive: true });
  const dir = await mkdtemp(resolve(".local/p6-tools-"));
  const bytes = Buffer.from("synthetic attachment bytes"),
    row = {
      id: "fixture",
      storageKey: "fixture-file",
      size: bytes.length,
      sha256: sha(bytes),
    },
    client = { query: async () => ({ rows: [row] }) };
  try {
    assert.equal(
      (await attachmentAudit(client, dir)).issues[0].code,
      "MISSING_OR_UNREADABLE_FILE",
    );
    await writeFile(resolve(dir, row.storageKey), bytes);
    assert.equal((await attachmentAudit(client, dir)).issues.length, 0);
    await writeFile(resolve(dir, row.storageKey), "corrupted");
    assert.equal(
      (await attachmentAudit(client, dir)).issues[0].code,
      "HASH_OR_SIZE_MISMATCH",
    );
    row.storageKey = "../escape";
    assert.equal(
      (await attachmentAudit(client, dir)).issues[0].code,
      "UNSAFE_STORAGE_KEY",
    );
  } finally {
    await unlink(resolve(dir, "fixture-file"));
    await rmdir(dir);
  }
});
