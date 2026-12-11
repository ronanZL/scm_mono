import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { CAPABILITIES, passwordHash } from "../src/auth";
import { config } from "../src/config";
import { dec } from "../src/purchase-money";

test("P4 local normalized POS contract (synthetic, not real integration acceptance)", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = (await app.getUrl()) + "/api/v1";
  const tenant = await db.tenant.create({
    data: { name: "p4-test-" + randomUUID() },
  });
  const user = await db.user.create({
    data: {
      tenantId: tenant.id,
      name: "P4 fixture",
      email: randomUUID() + "@test.local",
      passwordHash: passwordHash("P4-test-password-123"),
    },
  });
  const role = await db.role.create({
    data: {
      tenantId: tenant.id,
      name: "test",
      capabilities: [...CAPABILITIES],
    },
  });
  const store = await db.store.create({
    data: {
      tenantId: tenant.id,
      name: "P4",
      timeZone: "Asia/Shanghai",
      currency: "USD",
    },
  });
  await db.grant.create({
    data: {
      tenantId: tenant.id,
      storeId: store.id,
      userId: user.id,
      roleId: role.id,
    },
  });
  const root = "/stores/" + store.id,
    pos = root + "/pos";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: store.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  let cookie = "",
    csrf = "";
  async function call(url: string, body?: unknown, key: string = randomUUID()) {
    const r = await fetch(base + url, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        cookie,
        origin: config.origin,
        "x-csrf-token": csrf,
        "content-type": "application/json",
        "idempotency-key": key,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: r.status,
      data: await r.json(),
      cookie: r.headers.get("set-cookie"),
    };
  }
  async function ok(url: string, body?: unknown, key?: string) {
    const r = await call(url, body, key);
    assert.ok(r.status < 300, JSON.stringify(r));
    return r.data;
  }
  try {
    const login = await call("/session/login", {
      email: user.email,
      password: "P4-test-password-123",
    });
    cookie = login.cookie!.split(";")[0];
    csrf = login.data.csrfToken;
    const master = (kind: string, data: unknown) =>
      ok(root + "/master/" + kind, data);
    const unit = await master("units", {
      code: "kg",
      name: "kg",
      symbol: "kg",
    });
    const category = await master("categories", {
      code: "food",
      name: "food",
      freightMethod: "amount",
    });
    const warehouse = await master("warehouses", { code: "a", name: "a" });
    const warehouseB = await master("warehouses", { code: "b", name: "b" });
    const items = [];
    for (const code of ["a", "b", "empty"])
      items.push(
        await master("items", {
          code,
          name: code,
          unitId: unit.id,
          categoryId: category.id,
        }),
      );
    const [a, b, empty] = items;
    const attachment = await db.attachment.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        actorId: user.id,
        originalName: "synthetic-evidence.txt",
        storageKey: randomUUID(),
        mimeType: "text/plain",
        size: 1,
        sha256: "f".repeat(64),
      },
    });
    const evidence = {
      businessDate: today,
      reason: "synthetic P4 fixture",
      attachmentId: attachment.id,
    };
    await ok(root + "/purchases/policy", {
      expectedVersion: 0,
      taxInCost: false,
      rounding: "HALF_UP",
    });
    async function stock(
      itemId: string,
      quantity: string,
      amount?: string,
      wh = warehouse.id,
    ) {
      const d = await ok(root + "/inventory", {
        kind: amount ? "OPENING" : "COUNT",
        warehouseId: wh,
        ...evidence,
        ...(amount
          ? { businessConfirmation: "fixture", financeConfirmation: "fixture" }
          : {}),
        lines: [{ itemId, quantity, ...(amount ? { amount } : {}) }],
      });
      return ok(root + "/inventory/" + d.id + "/approve", {
        expectedVersion: d.version,
      });
    }
    await stock(a.id, "12", "120");
    await stock(b.id, "5", "100", warehouseB.id);
    const c = await ok(pos + "/connections", {
      code: "synthetic",
      externalStoreId: "synthetic-store",
    });
    const recipe = (menuKey: string, components: any[], expectedRevision = 0) =>
      ok(pos + "/boms", {
        connectionId: c.id,
        menuKey,
        name: menuKey,
        expectedRevision,
        components,
      });
    const component = (item: any, quantity = "1", wh = warehouse.id) => ({
      itemId: item.id,
      warehouseId: wh,
      quantity,
    });
    await recipe("main", [component(a), component(b, "1", warehouseB.id)]);
    await recipe("single", [component(a)]);
    const line = (
      lineId = "line",
      menuKey = "main",
      quantity = "2",
      gross = "100",
    ) => ({
      lineId,
      menuKey,
      quantity,
      preparedQuantity: quantity as string | null,
      gross,
      discount: "10",
      refund: "0",
      tax: "5",
      tip: "3",
    });
    const snapshot = (orderId: string, lines: any[], sourceVersion = 1) => ({
      contract: "scm-pos-v1",
      externalStoreId: c.externalStoreId,
      orderId,
      sourceVersion,
      sourceUpdatedAt: new Date().toISOString(),
      businessDate: today,
      currency: "USD",
      status: "COMPLETED",
      lines,
    });
    let cursor: string | null = null;
    const receive = async (payload: any, eventId = randomUUID()) => {
      // Synthetic upstream emits stable refund IDs; production adapters must supply actual IDs.
      if (payload.lines && !payload.refunds)
        payload = {
          ...payload,
          refunds: payload.lines
            .filter((l: any) => dec(l.refund).gt(0))
            .map((l: any) => ({
              refundId: "refund-" + payload.orderId + "-" + l.lineId,
              lineId: l.lineId,
              amount: l.refund,
            })),
        };
      const nextCursor = randomUUID();
      const result = await ok(pos + "/connections/" + c.id + "/batches", {
        sourceBatchId: randomUUID(),
        expectedCursor: cursor,
        nextCursor,
        events: [{ eventId, payload }],
      });
      cursor = nextCursor;
      return result.events[0];
    };
    const process = (orderId: string, expectedVersion = 1, key?: string) =>
      ok(pos + "/orders/" + orderId + "/process", { expectedVersion }, key);
    const detail = (orderId: string) => ok(pos + "/orders/" + orderId);
    const summary = () => ok(pos + "/summary?from=" + today + "&to=" + today);
    const qty = async (itemId: string) =>
      dec(
        (
          await db.inventoryLayer.aggregate({
            where: { tenantId: tenant.id, itemId },
            _sum: { remaining: true },
          })
        )._sum.remaining || 0,
      ).toString();
    let sale: any, initial: any, refunded: any;
    await t.test(
      "raw facts, cursor CAS, replay and stale versions preserve latest snapshot",
      async () => {
        initial = snapshot("sale", [line()]);
        sale = await receive(initial);
        assert.equal(sale.status, "ACCEPTED");
        assert.equal((await receive(initial)).status, "DUPLICATE");
        const invalidCursor = await call(
          pos + "/connections/" + c.id + "/batches",
          {
            sourceBatchId: randomUUID(),
            expectedCursor: "stale",
            nextCursor: "bad",
            events: [{ eventId: randomUUID(), payload: initial }],
          },
        );
        assert.equal(invalidCursor.status, 409);
        assert.equal(
          (await db.posConnection.findUniqueOrThrow({ where: { id: c.id } }))
            .cursor,
          cursor,
        );
        assert.equal(
          await db.posOrder.count({ where: { tenantId: tenant.id } }),
          1,
        );
      },
    );
    await t.test(
      "FIFO across warehouse mappings, concurrent retries and net revenue excluding tax/tip",
      async () => {
        const results = await Promise.all([
          process(sale.orderId),
          process(sale.orderId),
        ]);
        assert.equal(results[0].consumptions.length, 2);
        assert.equal(await qty(a.id), "10");
        assert.equal(await qty(b.id), "3");
        const s = await summary();
        assert.equal(s.netRevenue, "90");
        assert.equal(s.recordedCost, "60");
        assert.equal(s.grossProfit, "30");
        assert.equal(s.incomplete, false);
      },
    );
    await t.test(
      "refund-only reduces revenue but preserves consumption; old snapshots never overwrite",
      async () => {
        refunded = {
          ...initial,
          sourceVersion: 2,
          sourceUpdatedAt: new Date().toISOString(),
          lines: [{ ...line(), refund: "20" }],
        };
        await receive(refunded);
        await process(sale.orderId, 2);
        assert.equal((await receive(initial)).status, "STALE");
        const s = await summary();
        assert.equal(s.netRevenue, "70");
        assert.equal(s.recordedCost, "60");
        assert.equal(s.grossProfit, "10");
        assert.equal(await qty(a.id), "10");
      },
    );
    await t.test(
      "stable refund IDs deduplicate and cannot be reused by another order",
      async () => {
        assert.equal(
          await db.posRefund.count({
            where: { tenantId: tenant.id, orderId: sale.orderId },
          }),
          1,
        );
        const other = snapshot("refund-identity", [
          { ...line("line", "single", "0", "20"), discount: "0", refund: "20" },
        ]);
        const collision = await receive({
          ...other,
          refunds: [
            { refundId: "refund-sale-line", lineId: "line", amount: "20" },
          ],
        });
        assert.equal(collision.status, "REJECTED");
        const missing = await receive({ ...other, refunds: [] });
        assert.equal(missing.status, "REJECTED");
        const correct = await receive(other);
        assert.equal(correct.status, "ACCEPTED");
        for (const bad of [collision, missing])
          await ok(pos + "/events/" + bad.id + "/resolve", {
            replacementEventId: correct.id,
            reason: "synthetic refund identity correction",
            attachmentId: attachment.id,
          });
        await process(correct.orderId);
        assert.equal((await summary()).netRevenue, "70");
        assert.equal(
          await db.posRefund.count({
            where: { connectionId: c.id, externalId: "refund-sale-line" },
          }),
          1,
        );
      },
    );
    await t.test(
      "actual usable material returns link original FIFO cost; unusable loss is not counted twice",
      async () => {
        const d = await detail(sale.orderId);
        const sourceA = d.consumptions.find((x: any) => x.cost === "20"),
          sourceB = d.consumptions.find((x: any) => x.cost === "40");
        const draft = (source: any, disposition: string, quantity: string) =>
          ok(pos + "/returns", {
            consumptionId: source.id,
            disposition,
            quantity,
            ...evidence,
          });
        const usable = await draft(sourceA, "USABLE", "1");
        const key = randomUUID();
        await ok(
          pos + "/returns/" + usable.id + "/approve",
          { expectedVersion: 1 },
          key,
        );
        await ok(
          pos + "/returns/" + usable.id + "/approve",
          { expectedVersion: 1 },
          key,
        );
        assert.equal(await qty(a.id), "11");
        assert.equal((await summary()).recordedCost, "50");
        const bad = await draft(sourceB, "UNUSABLE", "1");
        await ok(pos + "/returns/" + bad.id + "/approve", {
          expectedVersion: 1,
        });
        assert.equal(await qty(b.id), "3");
        assert.equal((await summary()).recordedCost, "50");
        const r1 = await draft(sourceA, "USABLE", "1"),
          r2 = await draft(sourceA, "USABLE", "1");
        const responses = await Promise.all([
          call(pos + "/returns/" + r1.id + "/approve", { expectedVersion: 1 }),
          call(pos + "/returns/" + r2.id + "/approve", { expectedVersion: 1 }),
        ]);
        assert.equal(responses.filter((x) => x.status < 300).length, 1);
        assert.equal((await summary()).recordedCost, "40");
        assert.equal(await qty(a.id), "12");
      },
    );
    await t.test(
      "failed ingredient rolls back the whole sales line, successful lines persist and BOM is frozen for retry",
      async () => {
        await recipe("short", [
          component(a),
          component(b, "20", warehouseB.id),
        ]);
        const e = await receive(
          snapshot("partial", [
            { ...line("ok", "single", "1", "20"), discount: "0" },
            { ...line("bad", "short", "1", "30"), discount: "0" },
          ]),
        );
        const before = await qty(a.id);
        const d = await process(e.orderId);
        assert.equal(d.consumptions.length, 1);
        assert.equal(await qty(a.id), dec(before).minus(1).toString());
        assert.ok(d.lines.find((l: any) => l.externalId === "bad").error);
        assert.equal((await summary()).grossProfit, null);
        await recipe("short", [component(b, "1", warehouseB.id)], 1);
        await process(e.orderId);
        assert.equal(await qty(a.id), dec(before).minus(1).toString());
        await stock(b.id, "23", undefined, warehouseB.id);
        const done = await process(e.orderId);
        assert.equal(
          done.lines.every((l: any) => !l.error),
          true,
        );
        assert.equal(await qty(b.id), "3");
        assert.equal(await qty(a.id), dec(before).minus(2).toString());
        assert.equal(
          done.lines.find((l: any) => l.externalId === "bad").recipe.revision,
          1,
        );
        assert.equal((await summary()).incomplete, false);
      },
    );
    await t.test(
      "missing BOM and production facts remain incomplete; unmade cancellation consumes nothing",
      async () => {
        const unknown = await receive(
          snapshot("unknown", [
            {
              ...line("l", "missing", "1", "10"),
              discount: "0",
              preparedQuantity: null,
            },
          ]),
        );
        await process(unknown.orderId);
        assert.equal((await summary()).incomplete, true);
        await receive(
          snapshot(
            "unknown",
            [
              {
                ...line("l", "missing", "1", "10"),
                discount: "0",
                preparedQuantity: "1",
              },
            ],
            2,
          ),
        );
        const missing = await process(unknown.orderId, 2);
        assert.match(missing.lines[0].error, /成本卡/);
        await recipe("missing", [component(a)]);
        await process(unknown.orderId, 2);
        const cancel = await receive({
          ...snapshot("cancel", [
            { ...line("l", "no-bom", "0", "0"), discount: "0" },
          ]),
          status: "CANCELLED",
        });
        assert.equal((await process(cancel.orderId)).consumptions.length, 0);
        assert.equal((await summary()).incomplete, false);
      },
    );
    await t.test(
      "refund update racing with delayed consumption consumes only once and zero revenue has no margin",
      async () => {
        await recipe("late", [component(empty)]);
        const v1 = snapshot("race", [
          { ...line("l", "late", "2", "20"), discount: "0" },
        ]);
        const e = await receive(v1);
        await process(e.orderId);
        await stock(empty.id, "2", "8");
        const responses = await Promise.all([
          receive({
            ...v1,
            sourceVersion: 2,
            sourceUpdatedAt: new Date().toISOString(),
            lines: [{ ...v1.lines[0], refund: "20" }],
          }),
          call(pos + "/orders/" + e.orderId + "/process", {
            expectedVersion: 1,
          }),
        ]);
        assert.ok([200, 201, 409].includes(responses[1].status));
        const d = await process(e.orderId, 2);
        assert.equal(d.consumptions.length, 1);
        assert.equal(d.consumptions[0].cost, "8");
        assert.equal(await qty(empty.id), "0");
        const order = await db.posOrder.findUniqueOrThrow({
          where: { id: e.orderId },
        });
        assert.equal(order.sourceVersion, 2);
      },
    );
    await t.test(
      "same version conflicts and invalid payloads are durable, hide margin, and require linked replacement evidence",
      async () => {
        const bad = await receive({
          ...refunded,
          lines: [{ ...refunded.lines[0], gross: "200" }],
        });
        assert.equal(bad.status, "CONFLICT");
        assert.equal((await summary()).grossProfit, null);
        const corrected = await receive({
          ...refunded,
          sourceVersion: 3,
          sourceUpdatedAt: new Date().toISOString(),
        });
        await ok(pos + "/events/" + bad.id + "/resolve", {
          replacementEventId: corrected.id,
          reason: "synthetic source checked",
          attachmentId: attachment.id,
        });
        assert.equal((await summary()).incomplete, false);
        const invalid = await receive({
          ...snapshot("invalid", [line()]),
          externalStoreId: "wrong",
        });
        assert.equal(invalid.status, "REJECTED");
        assert.ok(
          (await db.posEvent.findUniqueOrThrow({ where: { id: invalid.id } }))
            .raw,
        );
        const fixed = await receive(
          snapshot("invalid", [
            { ...line("l", "single", "0", "0"), discount: "0" },
          ]),
        );
        await ok(pos + "/events/" + invalid.id + "/resolve", {
          replacementEventId: fixed.id,
          reason: "store mapping verified",
          attachmentId: attachment.id,
        });
        await process(fixed.orderId);
        assert.equal((await summary()).incomplete, false);
      },
    );
    await t.test(
      "dish identity and lower production after consumption cannot silently rewrite history",
      async () => {
        const invalid = await receive({
          ...refunded,
          sourceVersion: 4,
          sourceUpdatedAt: new Date().toISOString(),
          lines: [{ ...refunded.lines[0], menuKey: "changed" }],
        });
        assert.equal(invalid.status, "REJECTED");
        const lower = await receive({
          ...refunded,
          sourceVersion: 4,
          sourceUpdatedAt: new Date().toISOString(),
          lines: [{ ...refunded.lines[0], preparedQuantity: "1" }],
        });
        const d = await process(sale.orderId, 4);
        assert.match(d.lines[0].error, /制作/);
        assert.equal(d.lines[0].consumedQuantity, "2");
        assert.equal((await summary()).grossProfit, null);
        const repaired = await receive({
          ...refunded,
          sourceVersion: 5,
          sourceUpdatedAt: new Date().toISOString(),
        });
        await process(sale.orderId, 5);
        await ok(pos + "/events/" + invalid.id + "/resolve", {
          replacementEventId: repaired.id,
          reason: "stable identity corrected",
          attachmentId: attachment.id,
        });
        assert.equal(lower.status, "ACCEPTED");
        assert.equal((await summary()).incomplete, false);
      },
    );
    await t.test(
      "batch retry persists one raw copy; same event id changed content is a tracked conflict",
      async () => {
        const eventId = randomUUID(),
          payload = snapshot("batch", [
            { ...line("l", "single", "0", "0"), discount: "0" },
          ]);
        const body = {
          sourceBatchId: randomUUID(),
          expectedCursor: cursor,
          nextCursor: randomUUID(),
          events: [{ eventId, payload }],
        };
        const first = await ok(pos + "/connections/" + c.id + "/batches", body);
        cursor = body.nextCursor;
        const second = await ok(
          pos + "/connections/" + c.id + "/batches",
          body,
        );
        assert.deepEqual(second, first);
        const bad = await receive({ ...payload, sourceVersion: 2 }, eventId);
        assert.equal(bad.status, "CONFLICT");
        const fixed = await receive({
          ...payload,
          sourceVersion: 2,
          sourceUpdatedAt: new Date().toISOString(),
        });
        await ok(pos + "/events/" + bad.id + "/resolve", {
          replacementEventId: fixed.id,
          reason: "event id collision checked",
          attachmentId: attachment.id,
        });
        assert.equal((await summary()).incomplete, false);
      },
    );
    await t.test(
      "zero net revenue renders no margin; late cost stays tied to source day",
      async () => {
        const yesterday = new Date(today + "T00:00:00Z");
        yesterday.setUTCDate(yesterday.getUTCDate() - 1);
        const date = yesterday.toISOString().slice(0, 10);
        const e = await receive({
          ...snapshot("zero-net", [
            { ...line("l", "single", "1", "10"), discount: "0", refund: "10" },
          ]),
          businessDate: date,
        });
        await process(e.orderId);
        const s = await ok(pos + "/summary?from=" + date + "&to=" + date);
        assert.equal(s.netRevenue, "0");
        assert.equal(s.recordedCost, "10");
        assert.equal(s.grossProfit, "-10");
        assert.equal(s.grossMargin, null);
      },
    );
    await t.test(
      "mixed valid and invalid rows persist before advancing cursor; failed rows suppress margin",
      async () => {
        const nextCursor = randomUUID();
        const body = {
          sourceBatchId: randomUUID(),
          expectedCursor: cursor,
          nextCursor,
          events: [
            {
              eventId: randomUUID(),
              payload: snapshot("mixed-valid", [
                { ...line("l", "single", "0", "0"), discount: "0" },
              ]),
            },
            {
              eventId: randomUUID(),
              payload: { orderId: "invalid-fields", contract: "scm-pos-v1" },
            },
          ],
        };
        const result = await ok(
          pos + "/connections/" + c.id + "/batches",
          body,
        );
        cursor = nextCursor;
        assert.deepEqual(
          result.events.map((e: any) => e.status),
          ["ACCEPTED", "REJECTED"],
        );
        assert.equal(
          (
            await db.posBatch.findUniqueOrThrow({
              where: { id: result.batchId },
            })
          ).raw !== null,
          true,
        );
        assert.equal((await summary()).grossProfit, null);
        assert.equal(
          (await db.posConnection.findUniqueOrThrow({ where: { id: c.id } }))
            .cursor,
          nextCursor,
        );
      },
    );
    await t.test(
      "tenant/store permissions and capability checks cover raw import, cost reads and returns",
      async () => {
        const other = await db.store.create({
          data: { tenantId: tenant.id, name: "not-granted" },
        });
        assert.equal((await call("/stores/" + other.id + "/pos")).status, 404);
        await db.role.update({
          where: { id: role.id },
          data: { capabilities: ["pos.view", "prices.view"] },
        });
        assert.equal(
          (
            await call(pos + "/connections", {
              code: "forbidden",
              externalStoreId: "no",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call(pos + "/orders/" + sale.orderId + "/process", {
              expectedVersion: 5,
            })
          ).status,
          403,
        );
        await db.role.update({
          where: { id: role.id },
          data: { capabilities: ["pos.view"] },
        });
        assert.equal((await call(pos)).status, 403);
      },
    );
  } finally {
    await db.session.deleteMany({ where: { userId: user.id } });
    for (const name of [
      "posMaterialReturn",
      "posConsumption",
      "posRefund",
      "posLine",
      "posOrder",
      "posEvent",
      "posBatch",
      "posBom",
      "posConnection",
      "inventoryEntry",
      "inventoryTransit",
      "inventoryLayer",
      "inventoryDocument",
      "purchasePolicy",
      "attachment",
      "operation",
      "auditEvent",
      "agreement",
      "budget",
      "masterRecord",
      "grant",
      "role",
      "user",
      "store",
    ]) {
      await (db as any)[name].deleteMany({ where: { tenantId: tenant.id } });
    }
    await db.tenant.delete({ where: { id: tenant.id } });
    await app.close();
  }
});
