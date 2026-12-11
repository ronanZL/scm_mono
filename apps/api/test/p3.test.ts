import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { CAPABILITIES, passwordHash } from "../src/auth";
import { config } from "../src/config";
import { dec } from "../src/purchase-money";

test("P3 procurement and warehouse inventory PostgreSQL lifecycle", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = (await app.getUrl()) + "/api/v1";
  const tenant = await db.tenant.create({
    data: { name: "p3-" + randomUUID() },
  });
  const user = await db.user.create({
    data: {
      tenantId: tenant.id,
      name: "P3 tester",
      email: randomUUID() + "@test.local",
      passwordHash: passwordHash("P3-test-password-123"),
    },
  });
  const role = await db.role.create({
    data: { tenantId: tenant.id, name: "P3", capabilities: [...CAPABILITIES] },
  });
  const stores = [];
  for (const name of ["A", "B"]) {
    const s = await db.store.create({
      data: { tenantId: tenant.id, name, timeZone: "Asia/Shanghai" },
    });
    stores.push(s);
    await db.grant.create({
      data: {
        tenantId: tenant.id,
        storeId: s.id,
        userId: user.id,
        roleId: role.id,
      },
    });
  }
  const [a, b] = stores,
    root = (s: string) => "/stores/" + s,
    proc = root(a.id) + "/procurement",
    inv = (s: string) => root(s) + "/inventory",
    purchases = root(a.id) + "/purchases";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: a.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const prev = new Date(today + "T00:00:00Z");
  prev.setUTCMonth(prev.getUTCMonth() - 1);
  const prior = prev.toISOString().slice(0, 10);
  let cookie = "",
    csrf = "";
  async function call(
    url: string,
    body?: unknown,
    key: string = randomUUID(),
    method = body === undefined ? "GET" : "POST",
  ) {
    const r = await fetch(base + url, {
      method,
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
  const master = (store: string, kind: string, data: unknown) =>
    ok(root(store) + "/master/" + kind, data);
  async function fixtures(store: string) {
    const unit = await master(store, "units", {
        code: "kg",
        name: "kg",
        symbol: "kg",
      }),
      category = await master(store, "categories", {
        code: "food",
        name: "food",
        freightMethod: "amount",
      }),
      warehouse = await master(store, "warehouses", {
        code: "main",
        name: "main",
      }),
      second = await master(store, "warehouses", {
        code: "second",
        name: "second",
      }),
      supplier = await master(store, "suppliers", {
        code: "supplier",
        name: "supplier",
      });
    const item = await master(store, "items", {
        code: "item",
        name: "item",
        unitId: unit.id,
        categoryId: category.id,
      }),
      stock = await master(store, "items", {
        code: "stock",
        name: "stock",
        unitId: unit.id,
        categoryId: category.id,
      }),
      transfer = await master(store, "items", {
        code: "transfer",
        name: "transfer",
        unitId: unit.id,
        categoryId: category.id,
      }),
      empty = await master(store, "items", {
        code: "empty",
        name: "empty",
        unitId: unit.id,
        categoryId: category.id,
      });
    for (const i of [item, stock]) {
      await master(store, "supply-scopes", {
        code: i.code,
        supplierId: supplier.id,
        itemId: i.id,
      });
      await master(store, "agreements", {
        supplierId: supplier.id,
        itemId: i.id,
        unitId: unit.id,
        validFrom: "2020-01-01",
        validTo: "2099-12-31",
        priceBasisQuantity: "1",
        priceBasisAmount: i.id === stock.id ? "20" : "10",
        currency: "USD",
      });
    }
    await ok(root(store) + "/purchases/policy", {
      expectedVersion: 0,
      taxInCost: false,
      rounding: "HALF_UP",
    });
    const evidence = await db.attachment.create({
      data: {
        tenantId: tenant.id,
        storeId: store,
        actorId: user.id,
        originalName: "p3.pdf",
        storageKey: randomUUID(),
        mimeType: "application/pdf",
        size: 1,
        sha256: "0".repeat(64),
      },
    });
    return {
      unit,
      category,
      warehouse,
      second,
      supplier,
      item,
      stock,
      transfer,
      empty,
      evidence,
    };
  }
  try {
    const login = await call("/session/login", {
      email: user.email,
      password: "P3-test-password-123",
    });
    cookie = login.cookie!.split(";")[0];
    csrf = login.data.csrfToken;
    const fa = await fixtures(a.id),
      fb = await fixtures(b.id);
    const evidence = {
      businessDate: today,
      reason: "P3 test",
      attachmentId: fa.evidence.id,
    };
    const draft = (q = "10", date = today, freight = "0", item = fa.item) => ({
      supplierId: fa.supplier.id,
      warehouseId: fa.warehouse.id,
      businessDate: date,
      reason: "P3 test",
      attachmentId: fa.evidence.id,
      lines: [
        {
          itemId: item.id,
          unitId: fa.unit.id,
          quantity: q,
          discount: "0",
          tax: "0",
        },
      ],
      freight: [{ categoryId: fa.category.id, amount: freight, tax: "0" }],
    });
    const orderDetail = (id: string) => ok(proc + "/orders/" + id);
    const approveOrder = async (row: any) =>
      ok(proc + "/orders/" + row.id + "/approve", {
        expectedVersion: row.version,
        snapshotHash: row.snapshotHash,
      });
    const stockDraft = (
      kind: string,
      itemId: string,
      quantity: string,
      extra: any = {},
    ) => ({
      kind,
      warehouseId: fa.warehouse.id,
      ...evidence,
      lines: [{ itemId, quantity, ...extra.line }],
      ...extra,
      ...(extra.line ? { line: undefined } : {}),
    });
    const balance = async (
      store: string,
      warehouseId: string,
      itemId: string,
    ) => {
      const v = await db.inventoryLayer.aggregate({
        where: { tenantId: tenant.id, storeId: store, warehouseId, itemId },
        _sum: { remaining: true, remainingCost: true },
      });
      return {
        q: dec(v._sum.remaining || 0).toString(),
        cost: dec(v._sum.remainingCost || 0).toString(),
      };
    };
    const postStock = async (input: any, store = a.id) => {
      const row = await ok(inv(store), input);
      const result = await ok(inv(store) + "/" + row.id + "/approve", {
        expectedVersion: row.version,
      });
      return result;
    };
    await t.test(
      "request -> order -> cross-month receive 6 with all freight -> cancel remaining 4",
      async () => {
        await ok(proc + "/config", {
          expectedVersion: 0,
          requireOrder: true,
          requireRequest: true,
          autoReceive: false,
        });
        await master(a.id, "budgets", {
          month: prior.slice(0, 7),
          currency: "USD",
          amount: "105",
          enabled: true,
        });
        const input = draft("10", prior, "5");
        assert.equal(
          (await call(proc + "/orders", { data: input })).data.code,
          "REQUEST_REQUIRED",
        );
        const req = await ok(proc + "/requests", input);
        await ok(proc + "/requests/" + req.id + "/approve", {
          expectedVersion: req.version,
        });
        const order = await ok(proc + "/orders", {
          requestId: req.id,
          data: input,
        });
        await approveOrder(order);
        let d = await orderDetail(order.id);
        assert.equal(d.reserved, "105");
        const body = {
          ...evidence,
          expectedVersion: d.version,
          lines: [{ lineId: d.lines[0].id, quantity: "6" }],
          freight: [{ categoryId: fa.category.id, amount: "5", tax: "0" }],
        };
        const key = randomUUID(),
          r = await ok(proc + "/orders/" + order.id + "/receive", body, key);
        assert.equal(
          (await ok(proc + "/orders/" + order.id + "/receive", body, key)).id,
          r.id,
        );
        d = await orderDetail(order.id);
        assert.equal(d.reserved, "40");
        assert.equal(d.receipts[0].budget, "65");
        assert.equal(d.receipts[0].budgetMonth, prior.slice(0, 7));
        assert.equal(
          await db.purchaseEvent.count({ where: { purchaseId: r.id } }),
          1,
        );
        await ok(proc + "/orders/" + order.id + "/cancel", {
          ...evidence,
          expectedVersion: d.version,
        });
        d = await orderDetail(order.id);
        assert.equal(d.reserved, "0");
        assert.equal(d.lines[0].received, "6");
        assert.equal(
          (
            await db.orderBudgetEvent.aggregate({
              where: { orderId: order.id },
              _sum: { reservedDelta: true },
            })
          )._sum.reservedDelta!.toString(),
          "0",
        );
        const direct = await ok(purchases, draft("1"));
        assert.equal(
          (
            await call(purchases + "/" + direct.id + "/approve", {
              expectedVersion: direct.version,
              snapshotHash: direct.snapshotHash,
            })
          ).data.code,
          "ORDER_REQUIRED",
        );
        await ok(proc + "/config", {
          expectedVersion: 1,
          requireOrder: false,
          requireRequest: false,
          autoReceive: false,
        });
      },
    );
    await t.test(
      "partial receipts freeze order prices; final receipt closes reservation",
      async () => {
        const order = await ok(proc + "/orders", { data: draft() });
        await approveOrder(order);
        let d = await orderDetail(order.id);
        const agreement = await db.agreement.findFirstOrThrow({
          where: { storeId: a.id, itemId: fa.item.id },
        });
        await db.agreement.update({
          where: { id: agreement.id },
          data: { priceBasisAmount: "12", version: { increment: 1 } },
        });
        for (const q of ["6", "4"]) {
          await ok(proc + "/orders/" + order.id + "/receive", {
            ...evidence,
            expectedVersion: d.version,
            lines: [{ lineId: d.lines[0].id, quantity: q }],
            freight: [],
          });
          d = await orderDetail(order.id);
        }
        assert.equal(d.status, "CLOSED");
        assert.equal(d.reserved, "0");
        assert.equal(
          d.receipts
            .reduce((v: any, r: any) => dec(v).plus(r.payable), dec(0))
            .toString(),
          "100",
        );
        await db.agreement.update({
          where: { id: agreement.id },
          data: { priceBasisAmount: "10", version: { increment: 1 } },
        });
      },
    );
    let opening: any, direct: any;
    await t.test(
      "FIFO consumes warehouse layers and P2 returns see consumed stock",
      async () => {
        opening = await postStock(
          stockDraft("OPENING", fa.stock.id, "5", {
            line: { amount: "50" },
            businessConfirmation: "business checked",
            financeConfirmation: "finance checked",
          }),
        );
        direct = await ok(purchases, draft("5", today, "0", fa.stock));
        await ok(purchases + "/" + direct.id + "/approve", {
          expectedVersion: direct.version,
          snapshotHash: direct.snapshotHash,
        });
        const issue = await postStock(stockDraft("ISSUE", fa.stock.id, "6"));
        const entries = await db.inventoryEntry.findMany({
          where: { documentId: issue.id },
        });
        assert.equal(
          entries.reduce((v, e) => v.plus(e.cost), dec(0)).toString(),
          "-70",
        );
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.stock.id), {
          q: "4",
          cost: "80",
        });
        const d = await ok(purchases + "/" + direct.id);
        assert.equal(d.lines[0].remainingQuantity, "4");
        assert.equal(
          (
            await call(purchases + "/" + direct.id + "/cancel", {
              ...evidence,
              expectedVersion: d.version,
            })
          ).data.code,
          "DEPENDENCY_EXISTS",
        );
        assert.equal(
          (
            await call(purchases + "/" + direct.id + "/returns", {
              ...evidence,
              expectedVersion: d.version,
              lines: [{ lineId: d.lines[0].id, quantity: "5" }],
            })
          ).data.code,
          "INSUFFICIENT_STOCK",
        );
        assert.equal(
          (
            await call(inv(a.id) + "/" + opening.id + "/reverse", {
              ...evidence,
              expectedVersion: opening.version,
            })
          ).data.code,
          "DEPENDENCY_EXISTS",
        );
      },
    );
    await t.test(
      "count gains use moving average; count loss posts without second approval",
      async () => {
        await postStock(stockDraft("COUNT", fa.stock.id, "6"));
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.stock.id), {
          q: "6",
          cost: "120",
        });
        const count = await postStock(stockDraft("COUNT", fa.stock.id, "5"));
        assert.equal(count.status, "POSTED");
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.stock.id), {
          q: "5",
          cost: "100",
        });
        const blocked = await postStock(stockDraft("COUNT", fa.empty.id, "1"));
        assert.equal(blocked.status, "BLOCKED");
        assert.equal(
          await db.inventoryEntry.count({ where: { documentId: blocked.id } }),
          0,
        );
        await ok(inv(a.id) + "/" + blocked.id + "/resolve", {
          ...evidence,
          expectedVersion: blocked.version,
          reason: "cost source needed; no financial adjustment",
        });
      },
    );
    await t.test(
      "move carries cost and can reverse only before downstream consumption",
      async () => {
        const move = await postStock(
          stockDraft("MOVE", fa.stock.id, "2", {
            targetWarehouseId: fa.second.id,
          }),
        );
        assert.deepEqual(await balance(a.id, fa.second.id, fa.stock.id), {
          q: "2",
          cost: "40",
        });
        await ok(inv(a.id) + "/" + move.id + "/reverse", {
          ...evidence,
          expectedVersion: move.version,
        });
        assert.deepEqual(await balance(a.id, fa.second.id, fa.stock.id), {
          q: "0",
          cost: "0",
        });
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.stock.id), {
          q: "5",
          cost: "100",
        });
      },
    );
    await t.test(
      "concurrent stock-outs cannot overspend; stale count must be recounted",
      async () => {
        const count = await ok(
          inv(a.id),
          stockDraft("COUNT", fa.stock.id, "5"),
        );
        const first = await ok(inv(a.id), stockDraft("LOSS", fa.stock.id, "3")),
          second = await ok(inv(a.id), stockDraft("ISSUE", fa.stock.id, "3"));
        const results = await Promise.all(
          [first, second].map((d) =>
            call(inv(a.id) + "/" + d.id + "/approve", {
              expectedVersion: d.version,
            }),
          ),
        );
        assert.equal(
          results.filter((r) => r.status === 201).length,
          1,
          JSON.stringify(results),
        );
        assert.equal(
          results.find((r) => r.status !== 201)!.data.code,
          "INSUFFICIENT_STOCK",
        );
        assert.equal(
          (
            await call(inv(a.id) + "/" + count.id + "/approve", {
              expectedVersion: count.version,
            })
          ).data.code,
          "COUNT_STALE",
        );
      },
    );
    await t.test(
      "zero-stock amount differences are tracked and cannot affect future stock",
      async () => {
        const blocked = await postStock(
          stockDraft("ADJUST", fa.empty.id, "0", { line: { amount: "5" } }),
        );
        assert.equal(blocked.status, "BLOCKED");
        await postStock(
          stockDraft("OPENING", fa.empty.id, "1", {
            line: { amount: "10" },
            businessConfirmation: "checked",
            financeConfirmation: "checked",
          }),
        );
        assert.equal(
          (
            await call(inv(a.id) + "/" + blocked.id + "/approve", {
              expectedVersion: blocked.version,
            })
          ).status,
          409,
        );
        await ok(inv(a.id) + "/" + blocked.id + "/resolve", {
          ...evidence,
          expectedVersion: blocked.version,
          reason: "retained as separate exception",
        });
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.empty.id), {
          q: "1",
          cost: "10",
        });
      },
    );
    await t.test(
      "current value adjustment changes only remaining stock and rejects negative value",
      async () => {
        const adjusted = await postStock(
          stockDraft("ADJUST", fa.empty.id, "0", { line: { amount: "5" } }),
        );
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.empty.id), {
          q: "1",
          cost: "15",
        });
        await ok(inv(a.id) + "/" + adjusted.id + "/reverse", {
          ...evidence,
          expectedVersion: adjusted.version,
        });
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.empty.id), {
          q: "1",
          cost: "10",
        });
        const invalid = await ok(
          inv(a.id),
          stockDraft("ADJUST", fa.empty.id, "0", { line: { amount: "-11" } }),
        );
        assert.equal(
          (
            await call(inv(a.id) + "/" + invalid.id + "/approve", {
              expectedVersion: invalid.version,
            })
          ).status,
          422,
        );
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.empty.id), {
          q: "1",
          cost: "10",
        });
      },
    );
    await t.test(
      "transfer 10 -> receive 8 -> receive 2 preserves cost, batch and no inter-store payable",
      async () => {
        await postStock(
          stockDraft("OPENING", fa.transfer.id, "10", {
            line: {
              amount: "120",
              batchCode: "evidence-batch",
              expiresAt: "2028-01-01",
            },
            businessConfirmation: "checked",
            financeConfirmation: "checked",
          }),
        );
        const transfer = await postStock({
          ...stockDraft("TRANSFER", fa.transfer.id, "10", {
            targetStoreId: b.id,
            targetWarehouseId: fb.warehouse.id,
          }),
          lines: [
            {
              itemId: fa.transfer.id,
              targetItemId: fb.transfer.id,
              quantity: "10",
            },
          ],
        });
        let tr = await db.inventoryTransit.findFirstOrThrow({
          where: { documentId: transfer.id },
        });
        assert.equal(tr.remaining.toString(), "10");
        const body = {
          ...evidence,
          kind: "RECEIVE",
          quantity: "8",
          expectedVersion: tr.version,
        };
        const key = randomUUID();
        await ok(inv(a.id) + "/transit/" + tr.id, body, key);
        await ok(inv(a.id) + "/transit/" + tr.id, body, key);
        tr = await db.inventoryTransit.findUniqueOrThrow({
          where: { id: tr.id },
        });
        assert.equal(tr.remaining.toString(), "2");
        assert.equal(tr.remainingCost.toString(), "24");
        await ok(inv(a.id) + "/transit/" + tr.id, {
          ...evidence,
          kind: "RECEIVE",
          quantity: "2",
          expectedVersion: tr.version,
        });
        assert.deepEqual(await balance(b.id, fb.warehouse.id, fb.transfer.id), {
          q: "10",
          cost: "120",
        });
        const layers = await db.inventoryLayer.findMany({
          where: { storeId: b.id, itemId: fb.transfer.id },
        });
        assert.ok(
          layers.every(
            (l) =>
              l.batchCode === "evidence-batch" &&
              l.expiresAt!.toISOString().startsWith("2028-01-01"),
          ),
        );
        assert.equal(
          await db.purchaseEvent.count({ where: { storeId: b.id } }),
          0,
        );
        assert.equal(
          (
            await call(inv(a.id) + "/" + transfer.id + "/reverse", {
              ...evidence,
              expectedVersion: transfer.version,
            })
          ).data.code,
          "DEPENDENCY_EXISTS",
        );
      },
    );
    await t.test(
      "in-transit return and write-off are separate auditable outcomes",
      async () => {
        const transfer = await postStock(
          {
            kind: "TRANSFER",
            warehouseId: fb.warehouse.id,
            targetStoreId: a.id,
            targetWarehouseId: fa.warehouse.id,
            businessDate: today,
            reason: "return path",
            attachmentId: fb.evidence.id,
            lines: [
              {
                itemId: fb.transfer.id,
                targetItemId: fa.transfer.id,
                quantity: "4",
              },
            ],
          },
          b.id,
        );
        const transits = await db.inventoryTransit.findMany({
          where: { documentId: transfer.id },
        });
        const quotas = { RETURN: dec(1), WRITE_OFF: dec(1) };
        for (const original of transits) {
          let tr = original;
          for (const kind of ["RETURN", "WRITE_OFF", "RECEIVE"] as const) {
            const q =
              kind === "RECEIVE"
                ? dec(tr.remaining)
                : dec(tr.remaining).lt(quotas[kind])
                  ? dec(tr.remaining)
                  : quotas[kind];
            if (q.lte(0)) continue;
            await ok(inv(b.id) + "/transit/" + tr.id, {
              businessDate: today,
              reason: kind,
              attachmentId: fb.evidence.id,
              kind,
              quantity: q.toString(),
              expectedVersion: tr.version,
            });
            if (kind !== "RECEIVE") quotas[kind] = quotas[kind].minus(q);
            tr = await db.inventoryTransit.findUniqueOrThrow({
              where: { id: tr.id },
            });
          }
        }

        assert.deepEqual(await balance(b.id, fb.warehouse.id, fb.transfer.id), {
          q: "7",
          cost: "84",
        });
        assert.deepEqual(await balance(a.id, fa.warehouse.id, fa.transfer.id), {
          q: "2",
          cost: "24",
        });
      },
    );
    await t.test(
      "actual shipment auto-receipt deduplicates, failures remain visible and cancellable",
      async () => {
        await ok(proc + "/config", {
          expectedVersion: 2,
          requireOrder: false,
          requireRequest: false,
          autoReceive: true,
        });
        const order = await ok(proc + "/orders", { data: draft("3") });
        await approveOrder(order);
        let d = await orderDetail(order.id);
        const payload = {
          externalId: randomUUID(),
          receipt: {
            ...evidence,
            expectedVersion: d.version,
            lines: [{ lineId: d.lines[0].id, quantity: "2" }],
            freight: [],
          },
        };
        const shipment = await ok(
          proc + "/orders/" + order.id + "/shipments",
          payload,
        );
        assert.equal(shipment.status, "RECEIVED");
        assert.equal(
          (await ok(proc + "/orders/" + order.id + "/shipments", payload))
            .purchaseId,
          shipment.purchaseId,
        );
        d = await orderDetail(order.id);
        assert.equal(d.lines[0].received, "2");
        assert.equal(d.receipts.length, 1);
        const bad = await ok(proc + "/orders/" + order.id + "/shipments", {
          ...payload,
          externalId: randomUUID(),
          receipt: { ...payload.receipt, expectedVersion: d.version },
        });
        assert.equal(bad.status, "ERROR");
        assert.ok(bad.error);
        await ok(proc + "/shipments/" + bad.id + "/cancel", {
          reason: "supplier corrected shipment",
          attachmentId: fa.evidence.id,
        });
        await ok(proc + "/orders/" + order.id + "/cancel", {
          ...evidence,
          expectedVersion: d.version,
        });
      },
    );
    await t.test(
      "order reservations and direct purchases share the same budget ceiling",
      async () => {
        const used = await db.purchaseEvent.aggregate({
          where: { storeId: a.id, budgetMonth: today.slice(0, 7) },
          _sum: { budgetDelta: true },
        });
        await master(a.id, "budgets", {
          month: today.slice(0, 7),
          currency: "USD",
          amount: dec(used._sum.budgetDelta || 0)
            .plus(100)
            .toString(),
          enabled: true,
        });
        const orders = await Promise.all([
          ok(proc + "/orders", { data: draft("6") }),
          ok(proc + "/orders", { data: draft("6") }),
        ]);
        const results = await Promise.all(
          orders.map((o) =>
            call(proc + "/orders/" + o.id + "/approve", {
              expectedVersion: o.version,
              snapshotHash: o.snapshotHash,
            }),
          ),
        );
        assert.equal(
          results.filter((r) => r.status === 201).length,
          1,
          JSON.stringify(results),
        );
        assert.equal(
          results.find((r) => r.status !== 201)!.data.code,
          "BUDGET_EXCEEDED",
        );
        const direct = await ok(purchases, draft("5"));
        assert.equal(
          (
            await call(purchases + "/" + direct.id + "/approve", {
              expectedVersion: direct.version,
              snapshotHash: direct.snapshotHash,
            })
          ).data.code,
          "BUDGET_EXCEEDED",
        );
      },
    );
    await t.test(
      "both store grants are required for transfer actions and confidential transit listings",
      async () => {
        await db.grant.deleteMany({
          where: { storeId: b.id, userId: user.id },
        });
        assert.equal((await call(inv(b.id))).status, 404);
        const rows = await ok(inv(a.id));
        assert.equal(rows.transits.length, 0);
        const transit = await db.inventoryTransit.findFirstOrThrow({
          where: { storeId: a.id },
        });
        assert.equal(
          (
            await call(inv(a.id) + "/transit/" + transit.id, {
              ...evidence,
              kind: "RECEIVE",
              quantity: "1",
              expectedVersion: transit.version,
            })
          ).status,
          404,
        );
        await db.role.update({
          where: { id: role.id },
          data: { capabilities: ["inventory.view", "prices.view"] },
        });
        assert.equal(
          (await call(inv(a.id), stockDraft("LOSS", fa.stock.id, "1"))).status,
          403,
        );
      },
    );
  } finally {
    await db.session.deleteMany({ where: { userId: user.id } });
    for (const name of [
      "transitEvent",
      "inventoryEntry",
      "inventoryTransit",
      "inventoryLayer",
      "inventoryDocument",
      "procurementShipment",
      "orderBudgetEvent",
      "purchaseInvoiceLink",
      "paymentRecord",
      "stockMovement",
      "purchaseEvent",
      "purchaseLine",
      "purchaseInvoice",
      "purchase",
      "procurementOrderLine",
      "procurementOrder",
      "procurementRequest",
      "procurementConfig",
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
