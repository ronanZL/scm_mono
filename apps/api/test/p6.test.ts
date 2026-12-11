import { test } from "node:test";
import assert from "node:assert/strict";
import { fork, ChildProcess } from "node:child_process";
import { resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { CAPABILITIES, passwordHash } from "../src/auth";
import { config } from "../src/config";
function message(child: ChildProcess, stage: string): Promise<any> {
  return new Promise((ok, no) => {
    const timer = setTimeout(() => {
      cleanup();
      no(new Error("Worker timeout: " + stage));
    }, 10000);
    const received = (value: any) => {
      if (value.stage === stage) {
        cleanup();
        ok(value);
      }
    };
    const exited = () => {
      cleanup();
      no(new Error("Worker exited before " + stage));
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.off("message", received);
      child.off("exit", exited);
    };
    child.on("message", received);
    child.once("exit", exited);
  });
}
test("P6 process interruption, retry and opening reconciliation", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = await app.getUrl();
  const tenant = await db.tenant.create({
    data: { name: "P6 synthetic " + randomUUID() },
  });
  const user = await db.user.create({
    data: {
      tenantId: tenant.id,
      name: "P6",
      email: randomUUID() + "@test.local",
      passwordHash: passwordHash("P6-synthetic-password"),
    },
  });
  const store = await db.store.create({
    data: { tenantId: tenant.id, name: "P6", timeZone: "Asia/Shanghai" },
  });
  const role = await db.role.create({
    data: { tenantId: tenant.id, name: "P6", capabilities: [...CAPABILITIES] },
  });
  await db.grant.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      storeId: store.id,
      roleId: role.id,
    },
  });
  let cookie = "",
    csrf = "";
  const children: ChildProcess[] = [];
  const call = async (
    path: string,
    body?: unknown,
    key: string = randomUUID(),
    origin = base,
  ) =>
    fetch(origin + "/api/v1" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        cookie,
        origin: config.origin,
        "x-csrf-token": csrf,
        "idempotency-key": key,
        "content-type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const ok = async (path: string, body?: unknown, key?: string) => {
    const r = await call(path, body, key);
    const value = await r.json();
    assert.ok(r.ok, JSON.stringify(value));
    return value;
  };
  const stop = async (child: ChildProcess) => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, "exit");
    child.kill("SIGKILL");
    await exited;
  };
  const worker = async (id: string, mode: string) => {
    const child = fork(
      resolve(__dirname, "helpers/p6-crash-worker.js"),
      [id, mode],
      { env: process.env, stdio: ["ignore", "ignore", "ignore", "ipc"] },
    );
    children.push(child);
    return { child, url: (await message(child, "ready")).url };
  };
  try {
    const login = await call("/session/login", {
      email: user.email,
      password: "P6-synthetic-password",
    });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
    csrf = (await login.json()).csrfToken;
    const root = "/stores/" + store.id,
      master = (kind: string, body: unknown) =>
        ok(root + "/master/" + kind, body);
    const unit = await master("units", {
        code: "kg",
        name: "kg",
        symbol: "kg",
      }),
      category = await master("categories", {
        code: "food",
        name: "food",
        freightMethod: "amount",
      }),
      warehouse = await master("warehouses", { code: "main", name: "main" });
    const item = await master("items", {
      code: "item",
      name: "item",
      unitId: unit.id,
      categoryId: category.id,
    });
    await ok(root + "/purchases/policy", {
      expectedVersion: 0,
      taxInCost: false,
      rounding: "HALF_UP",
    });
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: store.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const evidence = await db.attachment.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        actorId: user.id,
        originalName: "synthetic crash fixture metadata",
        storageKey: randomUUID(),
        mimeType: "application/pdf",
        size: 0,
        sha256: "0".repeat(64),
      },
    });
    const input = {
      attachmentId: evidence.id,
      kind: "OPENING",
      warehouseId: warehouse.id,
      businessDate: today,
      reason: "P6 synthetic opening",
      businessConfirmation: "synthetic quantity checked",
      financeConfirmation: "synthetic amount checked",
      lines: [{ itemId: item.id, quantity: "10", amount: "100" }],
    };
    const doc = await ok(root + "/inventory", input),
      path = root + "/inventory/" + doc.id + "/approve",
      body = { expectedVersion: doc.version },
      key = randomUUID();
    await t.test(
      "kill after inventory writes but before commit rolls back all effects",
      async () => {
        const { child, url } = await worker(doc.id, "before-commit"),
          checkpoint = message(child, "checkpoint");
        const pending = call(path, body, key, url).catch(() => null);
        await checkpoint;
        await stop(child);
        await pending;
        assert.equal(
          (
            await db.inventoryDocument.findUniqueOrThrow({
              where: { id: doc.id },
            })
          ).status,
          "DRAFT",
        );
        assert.equal(
          await db.inventoryLayer.count({ where: { tenantId: tenant.id } }),
          0,
        );
        assert.equal(
          await db.inventoryEntry.count({ where: { tenantId: tenant.id } }),
          0,
        );
        assert.equal(
          await db.operation.count({ where: { tenantId: tenant.id, key } }),
          0,
        );
      },
    );
    await t.test(
      "retry after restart posts once; lost committed response is replayed",
      async () => {
        const { child, url } = await worker(doc.id, "after-commit"),
          checkpoint = message(child, "checkpoint");
        const pending = call(path, body, key, url).catch(() => null);
        await checkpoint;
        await stop(child);
        await pending;
        assert.equal(
          (
            await db.inventoryDocument.findUniqueOrThrow({
              where: { id: doc.id },
            })
          ).status,
          "POSTED",
        );
        const restarted = await worker(doc.id, "normal");
        const response = await call(path, body, key, restarted.url);
        assert.equal(response.status, 201);
        await response.json();
        await stop(restarted.child);
        assert.equal(
          await db.inventoryLayer.count({ where: { tenantId: tenant.id } }),
          1,
        );
        assert.equal(
          await db.inventoryEntry.count({ where: { tenantId: tenant.id } }),
          1,
        );
        assert.equal(
          await db.operation.count({ where: { tenantId: tenant.id, key } }),
          1,
        );
        const layer = await db.inventoryLayer.findFirstOrThrow({
          where: { tenantId: tenant.id },
        });
        assert.equal(layer.remaining.toString(), "10");
        assert.equal(layer.remainingCost.toString(), "100");
        assert.equal(
          await db.purchaseEvent.count({ where: { tenantId: tenant.id } }),
          0,
        );
        assert.equal(
          await db.paymentRecord.count({ where: { tenantId: tenant.id } }),
          0,
        );
        assert.equal(
          (await call(path, { expectedVersion: 999 }, key)).status,
          409,
        );
      },
    );
    await t.test(
      "opening requires confirmations and does not accept legacy payable fields",
      async () => {
        const incomplete = await ok(root + "/inventory", {
          ...input,
          financeConfirmation: undefined,
        });
        assert.equal(
          (
            await call(root + "/inventory/" + incomplete.id + "/approve", {
              expectedVersion: incomplete.version,
            })
          ).status,
          422,
        );
        assert.equal(
          (await call(root + "/inventory", { ...input, unpaidAmount: "100" }))
            .status,
          422,
        );
        const layers = await db.inventoryLayer.findMany({
            where: { tenantId: tenant.id },
          }),
          entries = await db.inventoryEntry.findMany({
            where: { tenantId: tenant.id },
          });
        assert.equal(
          layers[0].remaining.toString(),
          entries[0].quantity.toString(),
        );
        assert.equal(
          layers[0].remainingCost.toString(),
          entries[0].cost.toString(),
        );
      },
    );
    await t.test(
      "revoking approval takes effect for an existing session and retry",
      async () => {
        await db.role.update({
          where: { id: role.id },
          data: {
            capabilities: CAPABILITIES.filter((c) => c !== "inventory.approve"),
          },
        });
        assert.equal((await call(path, body, key)).status, 403);
        assert.equal(
          await db.inventoryEntry.count({ where: { tenantId: tenant.id } }),
          1,
        );
      },
    );
  } finally {
    for (const child of children) await stop(child);
    await db.session.deleteMany({ where: { userId: user.id } });
    for (const name of [
      "inventoryEntry",
      "inventoryLayer",
      "inventoryDocument",
      "purchasePolicy",
      "attachment",
      "operation",
      "auditEvent",
      "masterRecord",
      "grant",
      "role",
      "user",
      "store",
    ])
      await (db as any)[name].deleteMany({ where: { tenantId: tenant.id } });
    await db.tenant.delete({ where: { id: tenant.id } });
    await app.close();
  }
});
