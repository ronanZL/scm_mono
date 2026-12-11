import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { CAPABILITIES, passwordHash } from "../src/auth";
import { config } from "../src/config";
import { allocate, dec, money } from "../src/purchase-money";

test("P2 decimal allocation and rounding", () => {
  assert.equal(money("1.005", "USD", "HALF_EVEN").toString(), "1");
  assert.equal(money("1.005", "USD", "HALF_UP").toString(), "1.01");
  assert.equal(money("1.9", "JPY", "DOWN").toString(), "1");
  assert.equal(money("1.2345", "KWD", "UP").toString(), "1.235");
  assert.deepEqual(
    allocate(dec("0.01"), [dec(1), dec(1), dec(1)], "USD", "HALF_UP").map(
      String,
    ),
    ["0.01", "0", "0"],
  );
  assert.equal(
    dec("999999999999.123456").mul("3").toString(),
    "2999999999997.370368",
  );
});

test("P2 PostgreSQL purchase lifecycle and boundaries", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = (await app.getUrl()) + "/api/v1";
  const tenant = await db.tenant.create({
    data: { name: "p2-" + randomUUID() },
  });
  const store = await db.store.create({
    data: { tenantId: tenant.id, name: "P2", timeZone: "Asia/Shanghai" },
  });
  const where = { tenantId: tenant.id, storeId: store.id };
  const user = await db.user.create({
    data: {
      tenantId: tenant.id,
      email: randomUUID() + "@test.local",
      name: "P2",
      passwordHash: passwordHash("P2-test-password-123"),
    },
  });
  const role = await db.role.create({
    data: { tenantId: tenant.id, name: "P2", capabilities: [...CAPABILITIES] },
  });
  await db.grant.create({
    data: { ...where, userId: user.id, roleId: role.id },
  });
  const other = await db.store.create({
    data: { tenantId: tenant.id, name: "ungranted" },
  });
  const root = "/stores/" + store.id,
    path = root + "/purchases";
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
        origin: config.origin,
        cookie,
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
    assert.equal((await call(path)).status, 401);
    const login = await ok("/session/login", {
      email: user.email,
      password: "P2-test-password-123",
    });
    // Login cookie is read separately to keep helper focused on JSON assertions.
    const signed = await call("/session/login", {
      email: user.email,
      password: "P2-test-password-123",
    });
    cookie = signed.cookie!.split(";")[0];
    csrf = signed.data.csrfToken;
    assert.ok(login.user.id);
    const master = (kind: string, data: unknown) =>
      ok(root + "/master/" + kind, data);
    const unit = await master("units", {
      code: "kg",
      name: "kg",
      symbol: "kg",
    });
    const warehouse = await master("warehouses", {
      code: "main",
      name: "main",
    });
    const category = await master("categories", {
      code: "food",
      name: "food",
      freightMethod: "amount",
    });
    const item = await master("items", {
      code: "potato",
      name: "potato",
      unitId: unit.id,
      categoryId: category.id,
    });
    const supplier = await master("suppliers", { code: "s", name: "supplier" });
    await master("supply-scopes", {
      code: "scope",
      supplierId: supplier.id,
      itemId: item.id,
    });
    const agreementData = {
      supplierId: supplier.id,
      itemId: item.id,
      unitId: unit.id,
      validFrom: "2020-01-01",
      validTo: "2099-12-31",
      priceBasisQuantity: "1",
      priceBasisAmount: "10",
      currency: "USD",
      active: true,
    };
    const agreement = await master("agreements", agreementData);
    const attachment = await db.attachment.create({
      data: {
        ...where,
        actorId: user.id,
        originalName: "evidence.pdf",
        storageKey: randomUUID(),
        mimeType: "application/pdf",
        size: 1,
        sha256: "0".repeat(64),
      },
    });
    const foreignAttachment = await db.attachment.create({
      data: {
        tenantId: tenant.id,
        storeId: other.id,
        actorId: user.id,
        originalName: "foreign.pdf",
        storageKey: randomUUID(),
        mimeType: "application/pdf",
        size: 1,
        sha256: "0".repeat(64),
      },
    });
    const today = new Intl.DateTimeFormat("en-CA", {
      timeZone: store.timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const draft = (quantity = "10", tax = "0", freight = "0") => ({
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      businessDate: today,
      reason: "test receipt",
      attachmentId: attachment.id,
      lines: [
        { itemId: item.id, unitId: unit.id, quantity, discount: "0", tax },
      ],
      freight: [{ categoryId: category.id, amount: freight, tax: "0" }],
    });
    const evidence = {
      businessDate: today,
      reason: "test evidence",
      attachmentId: attachment.id,
    };
    const detail = (id: string) => ok(path + "/" + id);
    const approve = (r: any, key?: string) =>
      ok(
        path + "/" + r.id + "/approve",
        { expectedVersion: r.version, snapshotHash: r.snapshotHash },
        key,
      );
    await t.test(
      "explicit policy required; R05 cost and R01 budget are independent",
      async () => {
        assert.equal(
          (await call(path, draft())).data.code,
          "PURCHASE_POLICY_REQUIRED",
        );
        await ok(path + "/policy", {
          expectedVersion: 0,
          taxInCost: false,
          rounding: "HALF_UP",
        });
        const r = await ok(path, draft("10", "10", "5"));
        assert.equal(r.snapshot.payable, "115");
        assert.equal(r.snapshot.budget, "105");
        assert.equal(r.snapshot.cost, "105");
        await ok(path + "/policy", {
          expectedVersion: 1,
          taxInCost: true,
          rounding: "HALF_UP",
        });
        const changed = await call(path + "/" + r.id + "/approve", {
          expectedVersion: r.version,
          snapshotHash: r.snapshotHash,
        });
        assert.equal(changed.data.code, "PRICE_CHANGED");
        const refreshed = await ok(path + "/" + r.id + "/draft", {
          expectedVersion: r.version,
          data: draft("10", "10", "5"),
        });
        assert.equal(refreshed.snapshot.cost, "115");
        await approve(refreshed);
        const stored = await detail(r.id);
        assert.equal(stored.payable, "115");
        assert.equal(stored.lines[0].cost, "115");
      },
    );
    let receipt: any;
    await t.test(
      "JSONB snapshot stable, duplicate and concurrent approval post exactly once",
      async () => {
        const r = await ok(path, draft());
        receipt = await detail(r.id);
        const key = randomUUID(),
          body = {
            expectedVersion: receipt.version,
            snapshotHash: receipt.snapshotHash,
          };
        const results = await Promise.all([
          call(path + "/" + r.id + "/approve", body, key),
          call(path + "/" + r.id + "/approve", body, key),
        ]);
        assert.ok(
          results.every((r) => r.status === 201),
          JSON.stringify(results),
        );
        assert.equal(
          await db.purchaseEvent.count({
            where: { purchaseId: r.id, kind: "RECEIPT" },
          }),
          1,
        );
        assert.equal(
          await db.purchaseLine.count({ where: { purchaseId: r.id } }),
          1,
        );
        assert.equal(
          (
            await call(
              path + "/" + r.id + "/approve",
              { ...body, snapshotHash: "f".repeat(64) },
              key,
            )
          ).status,
          409,
        );
        receipt = await detail(r.id);
      },
    );
    await t.test(
      "pay 20 then 80 preserves payable; return 30 preserves real payments; refund clears credit",
      async () => {
        const pay = async (kind: string, amount: string) => {
          await ok(path + "/" + receipt.id + "/payments", {
            ...evidence,
            expectedVersion: receipt.version,
            kind,
            amount,
          });
          receipt = await detail(receipt.id);
        };
        await pay("PAYMENT", "20");
        assert.equal(receipt.payable, "100");
        assert.equal(receipt.outstanding, "80");
        await pay("PAYMENT", "80");
        assert.equal(receipt.outstanding, "0");
        assert.equal(receipt.netPaid, "100");
        assert.equal(
          (
            await call(path + "/" + receipt.id + "/payments", {
              ...evidence,
              expectedVersion: receipt.version,
              kind: "PAYMENT",
              amount: "1",
            })
          ).data.code,
          "EXCESS_PAYMENT",
        );
        await ok(path + "/" + receipt.id + "/returns", {
          ...evidence,
          expectedVersion: receipt.version,
          lines: [{ lineId: receipt.lines[0].id, quantity: "3" }],
        });
        receipt = await detail(receipt.id);
        assert.equal(receipt.payable, "70");
        assert.equal(receipt.netPaid, "100");
        assert.equal(receipt.refundDue, "30");
        assert.equal(receipt.payments.length, 2);
        assert.equal(receipt.lines[0].remainingQuantity, "7");
        await pay("REFUND", "30");
        assert.equal(receipt.netPaid, "70");
        assert.equal(receipt.refundDue, "0");
        assert.equal(
          (
            await call(path + "/" + receipt.id + "/returns", {
              ...evidence,
              expectedVersion: receipt.version,
              lines: [{ lineId: receipt.lines[0].id, quantity: "8" }],
            })
          ).data.code,
          "INSUFFICIENT_STOCK",
        );
        assert.equal((await detail(receipt.id)).payable, "70");
      },
    );
    await t.test(
      "payment correction retains original and cannot over-correct",
      async () => {
        const r = await ok(path, draft());
        await approve(r);
        let d = await detail(r.id);
        const payment = await ok(path + "/" + r.id + "/payments", {
          ...evidence,
          expectedVersion: d.version,
          kind: "PAYMENT",
          amount: "80",
        });
        d = await detail(r.id);
        await ok(path + "/" + r.id + "/payments", {
          ...evidence,
          expectedVersion: d.version,
          kind: "CORRECTION",
          originalId: payment.id,
          amount: "10",
        });
        d = await detail(r.id);
        assert.equal(d.netPaid, "70");
        assert.deepEqual(
          d.payments.map((p: any) => p.amount),
          ["80", "-10"],
        );
        assert.equal(
          (
            await call(path + "/" + r.id + "/payments", {
              ...evidence,
              expectedVersion: d.version,
              kind: "CORRECTION",
              originalId: payment.id,
              amount: "71",
            })
          ).data.code,
          "EXCESS_CORRECTION",
        );
      },
    );
    await t.test(
      "invoices many-to-many never post; scope and over-allocation enforced",
      async () => {
        const inv = await ok(path + "/invoices", {
          supplierId: supplier.id,
          number: randomUUID(),
          amount: "100",
          attachmentId: attachment.id,
        });
        receipt = await detail(receipt.id);
        await ok(path + "/" + receipt.id + "/invoices", {
          expectedVersion: receipt.version,
          invoiceId: inv.id,
          amount: "50",
        });
        const r = await ok(path, draft("5"));
        await approve(r);
        let d = await detail(r.id);
        await ok(path + "/" + r.id + "/invoices", {
          expectedVersion: d.version,
          invoiceId: inv.id,
          amount: "50",
        });
        d = await detail(r.id);
        assert.equal(
          (
            await call(path + "/" + r.id + "/invoices", {
              expectedVersion: d.version,
              invoiceId: inv.id,
              amount: "51",
            })
          ).data.code,
          "INVOICE_OVERALLOCATED",
        );
        receipt = await detail(receipt.id);
        assert.equal(receipt.payable, "70");
        assert.equal(receipt.missingInvoice, false);
        assert.equal(
          (
            await call(path + "/invoices", {
              supplierId: supplier.id,
              number: "bad",
              amount: "10",
              attachmentId: foreignAttachment.id,
            })
          ).data.code,
          "INVALID_ATTACHMENT",
        );
      },
    );
    await t.test(
      "R02 agreement change blocks stale draft and approval freezes snapshots",
      async () => {
        const r = await ok(path, draft());
        const updated = await call(
          root + "/master/agreements/" + agreement.id,
          {
            expectedVersion: 1,
            data: { ...agreementData, priceBasisAmount: "11" },
          },
          undefined,
          "PATCH",
        );
        assert.equal(updated.status, 200);
        assert.equal(
          (
            await call(path + "/" + r.id + "/approve", {
              expectedVersion: r.version,
              snapshotHash: r.snapshotHash,
            })
          ).data.code,
          "PRICE_CHANGED",
        );
        const refreshed = await ok(path + "/" + r.id + "/draft", {
          expectedVersion: r.version,
          data: draft(),
        });
        assert.equal(refreshed.snapshot.payable, "110");
        await approve(refreshed);
        assert.equal((await detail(receipt.id)).snapshot.payable, "100");
        await call(
          root + "/master/agreements/" + agreement.id,
          { expectedVersion: 2, data: agreementData },
          undefined,
          "PATCH",
        );
      },
    );
    await t.test(
      "split returns reconcile full source including small tax/freight tails",
      async () => {
        const r = await ok(path, draft("3", "0.01", "0.01"));
        await approve(r);
        let d = await detail(r.id);
        for (let n = 0; n < 3; n++) {
          await ok(path + "/" + r.id + "/returns", {
            ...evidence,
            expectedVersion: d.version,
            lines: [{ lineId: d.lines[0].id, quantity: "1" }],
          });
          d = await detail(r.id);
        }
        assert.equal(d.payable, "0");
        assert.equal(d.lines[0].returnedCost, "30.02");
        assert.equal(d.lines[0].remainingQuantity, "0");
        assert.equal(
          (
            await db.stockMovement.aggregate({
              where: { lineId: d.lines[0].id },
              _sum: { cost: true },
            })
          )._sum.cost!.toString(),
          "0",
        );
      },
    );
    await t.test(
      "cancellation preserves payment and reverses inventory and budget",
      async () => {
        const r = await ok(path, draft());
        await approve(r);
        let d = await detail(r.id);
        await ok(path + "/" + r.id + "/payments", {
          ...evidence,
          expectedVersion: d.version,
          kind: "PAYMENT",
          amount: "20",
        });
        d = await detail(r.id);
        await ok(path + "/" + r.id + "/cancel", {
          ...evidence,
          expectedVersion: d.version,
        });
        d = await detail(r.id);
        assert.equal(d.payable, "0");
        assert.equal(d.netPaid, "20");
        assert.equal(d.refundDue, "20");
        assert.equal(d.lines[0].remainingQuantity, "0");
        assert.equal(d.status, "DRAFT");
        await ok(path + "/" + r.id + "/payments", {
          ...evidence,
          expectedVersion: d.version,
          kind: "REFUND",
          amount: "20",
        });
        d = await detail(r.id);
        await approve(d);
        d = await detail(r.id);
        assert.equal(d.payable, "100");
        assert.equal(d.netPaid, "0");
        assert.equal(d.lines.length, 1);
        assert.equal(d.lines[0].remainingQuantity, "10");
        await ok(path + "/" + r.id + "/returns", {
          ...evidence,
          expectedVersion: d.version,
          lines: [{ lineId: d.lines[0].id, quantity: "1" }],
        });
        d = await detail(r.id);
        assert.equal(d.payable, "90");
        assert.equal(
          (
            await call(path + "/" + r.id + "/cancel", {
              ...evidence,
              expectedVersion: d.version,
            })
          ).data.code,
          "DEPENDENCY_EXISTS",
        );
      },
    );
    await t.test(
      "cross-month return offsets original budget month and keeps recording time",
      async () => {
        const priorDate = new Date(today + "T00:00:00Z");
        priorDate.setUTCMonth(priorDate.getUTCMonth() - 1);
        const prior = priorDate.toISOString().slice(0, 10);
        const input = { ...draft("2"), businessDate: prior };
        const noEvidence = { ...input, attachmentId: undefined };
        assert.equal(
          (await call(path, noEvidence)).data.code,
          "BACKDATE_EVIDENCE",
        );
        const r = await ok(path, input);
        await approve(r);
        let d = await detail(r.id);
        assert.equal(d.events[0].budgetMonth, prior.slice(0, 7));
        assert.notEqual(d.createdAt.slice(0, 10), prior);
        await ok(path + "/" + r.id + "/returns", {
          ...evidence,
          expectedVersion: d.version,
          lines: [{ lineId: d.lines[0].id, quantity: "2" }],
        });
        d = await detail(r.id);
        assert.equal(d.payable, "0");
        assert.ok(
          d.events.every((e: any) => e.budgetMonth === prior.slice(0, 7)),
        );
        assert.equal(d.events[1].businessDate.slice(0, 10), today);
      },
    );
    await t.test(
      "mixed category freight uses explicit category totals and validates weights",
      async () => {
        const weightCategory = await master("categories", {
          code: "weight",
          name: "weight",
          freightMethod: "weight",
        });
        const weighted = await master("items", {
          code: "weighted",
          name: "weighted",
          unitId: unit.id,
          categoryId: weightCategory.id,
        });
        await master("supply-scopes", {
          code: "scope2",
          supplierId: supplier.id,
          itemId: weighted.id,
        });
        await master("agreements", {
          ...agreementData,
          itemId: weighted.id,
          priceBasisQuantity: "3",
          priceBasisAmount: "10",
        });
        const input = {
          ...draft("2", "1", "0.01"),
          lines: [
            ...draft("2", "1").lines,
            {
              itemId: weighted.id,
              unitId: unit.id,
              quantity: "3",
              discount: "0",
              tax: "0",
              weight: "2",
            },
          ],
          freight: [
            { categoryId: category.id, amount: "0.01", tax: "0" },
            { categoryId: weightCategory.id, amount: "5", tax: "1" },
          ],
        };
        const missing = {
          ...input,
          lines: input.lines.map((l) => ({ ...l, weight: undefined })),
        };
        assert.equal((await call(path, missing)).data.code, "WEIGHT_REQUIRED");
        const r = await ok(path, input);
        assert.equal(r.snapshot.payable, "37.01");
        assert.equal(r.snapshot.budget, "35.01");
        assert.equal(r.snapshot.cost, "37.01");
        assert.equal(r.snapshot.lines[1].net, "10");
        assert.equal(r.snapshot.lines[1].freight, "5");
        const bad = {
          ...input,
          lines: input.lines.map((l) => ({ ...l, tax: "0.001" })),
        };
        assert.equal((await call(path, bad)).data.code, "AMOUNT_PRECISION");
        await approve(r);
        assert.equal((await detail(r.id)).lines.length, 2);
      },
    );
    await t.test(
      "concurrent approvals cannot exceed remaining budget; failure rolls back",
      async () => {
        const used = await db.purchaseEvent.aggregate({
          where,
          _sum: { budgetDelta: true },
        });
        await master("budgets", {
          month: today.slice(0, 7),
          currency: "USD",
          amount: dec(used._sum.budgetDelta || 0)
            .plus(100)
            .toString(),
          enabled: true,
        });
        const a = await ok(path, draft("6")),
          b = await ok(path, draft("6"));
        const results = await Promise.all(
          [a, b].map((r) =>
            call(path + "/" + r.id + "/approve", {
              expectedVersion: r.version,
              snapshotHash: r.snapshotHash,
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
        const loser = results[0].status === 201 ? b : a;
        assert.equal(
          await db.purchaseLine.count({ where: { purchaseId: loser.id } }),
          0,
        );
        assert.equal(
          await db.purchaseEvent.count({ where: { purchaseId: loser.id } }),
          0,
        );
      },
    );
    await t.test(
      "foreign store and restricted permissions cannot read or post",
      async () => {
        assert.equal(
          (await call("/stores/" + other.id + "/purchases/" + receipt.id))
            .status,
          404,
        );
        await db.role.update({
          where: { id: role.id },
          data: { capabilities: ["purchase.view", "prices.view"] },
        });
        assert.equal((await call(path, draft())).status, 403);
        assert.equal(
          (
            await call(path + "/policy", {
              expectedVersion: 2,
              taxInCost: false,
              rounding: "HALF_UP",
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call(path + "/" + receipt.id + "/payments", {
              ...evidence,
              expectedVersion: receipt.version,
              kind: "PAYMENT",
              amount: "1",
            })
          ).status,
          403,
        );
        await db.role.update({
          where: { id: role.id },
          data: { capabilities: ["purchase.view"] },
        });
        assert.equal((await call(path)).status, 403);
      },
    );
  } finally {
    await db.session.deleteMany({ where: { userId: user.id } });
    for (const model of [
      db.transitEvent, db.inventoryEntry, db.inventoryTransit, db.inventoryLayer, db.inventoryDocument, db.procurementShipment, db.orderBudgetEvent,
      db.purchaseInvoiceLink,
      db.paymentRecord,
      db.stockMovement,
      db.purchaseEvent,
      db.purchaseLine,
      db.purchaseInvoice,
      db.purchase,
      db.procurementOrderLine, db.procurementOrder, db.procurementRequest, db.procurementConfig,
      db.purchasePolicy,
      db.attachment,
      db.operation,
      db.auditEvent,
      db.agreement,
      db.budget,
      db.masterRecord,
      db.grant,
      db.role,
      db.user,
      db.store,
    ] as any[])
      await model.deleteMany({ where: { tenantId: tenant.id } });
    await db.tenant.delete({ where: { id: tenant.id } });
    await app.close();
  }
});
