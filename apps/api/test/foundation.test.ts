import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { passwordHash, CAPABILITIES } from "../src/auth";
import { config } from "../src/config";

test("P1 real PostgreSQL API boundaries", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = (await app.getUrl()) + "/api/v1";
  const tenants: string[] = [];
  async function fixture(all = true) {
    const tenant = await db.tenant.create({
      data: { name: "test-" + randomUUID() },
    });
    tenants.push(tenant.id);
    const store = await db.store.create({
      data: { tenantId: tenant.id, name: "test" },
    });
    const user = await db.user.create({
      data: {
        tenantId: tenant.id,
        name: "tester",
        email: randomUUID() + "@test.local",
        passwordHash: passwordHash("Test-only-password-123"),
      },
    });
    const role = await db.role.create({
      data: {
        tenantId: tenant.id,
        name: "test",
        capabilities: all ? [...CAPABILITIES] : ["masterdata.view"],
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
    return { tenant, store, user };
  }
  let cookie = "",
    csrf = "";
  async function call(
    path: string,
    method = "GET",
    body?: unknown,
    key = randomUUID(),
    auth = true,
  ) {
    const res = await fetch(base + path, {
      method,
      headers: {
        origin: config.origin,
        ...(auth ? { cookie, "x-csrf-token": csrf } : {}),
        "content-type": "application/json",
        "idempotency-key": key,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return {
      status: res.status,
      data: await res.json(),
      cookie: res.headers.get("set-cookie"),
    };
  }
  try {
    const a = await fixture(),
      b = await fixture(false),
      prefix = "/stores/" + a.store.id;
    await t.test("unauthenticated requests rejected", async () =>
      assert.equal((await call(prefix + "/master/units")).status, 401),
    );
    const signed = await call(
      "/session/login",
      "POST",
      { email: a.user.email, password: "Test-only-password-123" },
      undefined,
      false,
    );
    assert.equal(signed.status, 201);
    cookie = signed.cookie!.split(";")[0];
    csrf = signed.data.csrfToken;
    await t.test("origin and CSRF enforced", async () => {
      const res = await fetch(base + prefix + "/master/units", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      });
      assert.equal(res.status, 403);
      const old = csrf;
      csrf = "wrong";
      assert.equal(
        (await call(prefix + "/master/units", "POST", {})).status,
        403,
      );
      csrf = old;
    });
    await t.test("other tenant and ungranted store rejected", async () => {
      assert.equal(
        (await call("/stores/" + b.store.id + "/master/units")).status,
        404,
      );
      const other = await db.store.create({
        data: { tenantId: a.tenant.id, name: "ungranted" },
      });
      assert.equal(
        (await call("/stores/" + other.id + "/master/units")).status,
        404,
      );
    });
    async function create(kind: string, data: unknown) {
      const r = await call(prefix + "/master/" + kind, "POST", data);
      assert.equal(r.status, 201, JSON.stringify(r.data));
      return r.data;
    }
    const key = randomUUID(),
      unitBody = { code: "kg", name: "kilogram", symbol: "kg" };
    let unit: any;
    await t.test(
      "retry produces one row and audit; changed request conflicts",
      async () => {
        const r = await call(prefix + "/master/units", "POST", unitBody, key);
        assert.equal(r.status, 201);
        unit = r.data;
        const again = await call(
          prefix + "/master/units",
          "POST",
          unitBody,
          key,
        );
        assert.equal(again.data.id, unit.id);
        assert.equal(
          await db.auditEvent.count({ where: { entityId: unit.id } }),
          1,
        );
        assert.equal(
          (
            await call(
              prefix + "/master/units",
              "POST",
              { ...unitBody, name: "different" },
              key,
            )
          ).status,
          409,
        );
      },
    );
    await t.test("optimistic concurrency rejects stale updates", async () => {
      const data = { ...unitBody, name: "kg updated" };
      assert.equal(
        (
          await call(prefix + "/master/units/" + unit.id, "PATCH", {
            expectedVersion: 1,
            data,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await call(prefix + "/master/units/" + unit.id, "PATCH", {
            expectedVersion: 1,
            data,
          })
        ).status,
        409,
      );
    });
    const category = await create("categories", { code: "food", name: "food" });
    const item = await create("items", {
      code: "potato",
      name: "potato",
      unitId: unit.id,
      categoryId: category.id,
    });
    const supplier = await create("suppliers", {
      code: "supplier",
      name: "supplier",
    });
    const agreement = {
      supplierId: supplier.id,
      itemId: item.id,
      unitId: unit.id,
      validFrom: "2026-12-01",
      validTo: "2026-12-31",
      priceBasisQuantity: "3",
      priceBasisAmount: "10",
      currency: "USD",
    };
    await t.test(
      "agreement requires supply scope and overlapping concurrent writes cannot pass",
      async () => {
        assert.equal(
          (await call(prefix + "/master/agreements", "POST", agreement)).status,
          422,
        );
        await create("supply-scopes", {
          code: "scope",
          supplierId: supplier.id,
          itemId: item.id,
        });
        const results = await Promise.all([
          call(prefix + "/master/agreements", "POST", agreement),
          call(prefix + "/master/agreements", "POST", agreement),
        ]);
        assert.equal(
          results.filter((x) => x.status === 201).length,
          1,
          JSON.stringify(results),
        );
        assert.equal(
          await db.agreement.count({ where: { storeId: a.store.id } }),
          1,
        );
      },
    );
    await t.test(
      "budget validates currency precision and foreign references fail",
      async () => {
        assert.equal(
          (
            await call(prefix + "/master/budgets", "POST", {
              month: "2026-12",
              currency: "USD",
              amount: "100.001",
              enabled: true,
            })
          ).status,
          422,
        );
        await create("budgets", {
          month: "2026-12",
          currency: "USD",
          amount: "100.00",
          enabled: true,
        });
        assert.equal(
          (
            await call(prefix + "/master/items", "POST", {
              code: "invalid",
              name: "bad",
              unitId: randomUUID(),
              categoryId: category.id,
            })
          ).status,
          422,
        );
      },
    );
    await t.test("attachments scoped and downloaded exactly", async () => {
      const form = new FormData();
      form.append("file", new Blob(["%PDF-1.4\ntest"]), "test.pdf");
      const res = await fetch(base + prefix + "/attachments", {
        method: "POST",
        headers: { origin: config.origin, cookie, "x-csrf-token": csrf },
        body: form,
      });
      assert.equal(res.status, 201);
      const attachment = await res.json();
      const download = await fetch(
        base + prefix + "/attachments/" + attachment.id,
        { headers: { cookie } },
      );
      assert.equal(download.status, 200);
      assert.equal(await download.text(), "%PDF-1.4\ntest");
      assert.equal(
        (await call("/stores/" + b.store.id + "/attachments/" + attachment.id))
          .status,
        404,
      );
    });
    await t.test("limited role cannot write or see prices", async () => {
      const r = await call(
        "/session/login",
        "POST",
        { email: b.user.email, password: "Test-only-password-123" },
        undefined,
        false,
      );
      const oldCookie = cookie,
        oldCsrf = csrf;
      cookie = r.cookie!.split(";")[0];
      csrf = r.data.csrfToken;
      assert.equal(
        (
          await call(
            "/stores/" + b.store.id + "/master/units",
            "POST",
            unitBody,
          )
        ).status,
        403,
      );
      assert.equal(
        (await call("/stores/" + b.store.id + "/master/agreements")).status,
        403,
      );
      cookie = oldCookie;
      csrf = oldCsrf;
    });
    await t.test(
      "new store inherits creator grants and validates configuration",
      async () => {
        assert.equal(
          (
            await call(prefix + "/security/stores", "POST", {
              name: "bad",
              currency: "USD",
              timeZone: "bad/time",
            })
          ).status,
          422,
        );
        const r = await call(prefix + "/security/stores", "POST", {
          name: "second",
          currency: "USD",
          timeZone: "America/Chicago",
        });
        assert.equal(r.status, 201, JSON.stringify(r.data));
        assert.equal(
          (await call("/stores/" + r.data.id + "/master/units")).status,
          200,
        );
      },
    );
    await t.test("logout revokes session", async () => {
      assert.equal((await call("/session/logout", "POST", {})).status, 201);
      assert.equal((await call("/session")).status, 401);
    });
    await t.test("password change revokes all existing sessions", async () => {
      const r = await call(
        "/session/login",
        "POST",
        { email: a.user.email, password: "Test-only-password-123" },
        undefined,
        false,
      );
      cookie = r.cookie!.split(";")[0];
      csrf = r.data.csrfToken;
      assert.equal(
        (
          await call("/session/password", "POST", {
            currentPassword: "Test-only-password-123",
            newPassword: "Changed-test-password-123",
          })
        ).status,
        201,
      );
      assert.equal((await call("/session")).status, 401);
      assert.equal(
        (
          await call(
            "/session/login",
            "POST",
            { email: a.user.email, password: "Test-only-password-123" },
            undefined,
            false,
          )
        ).status,
        401,
      );
    });
  } finally {
    // Delete only this run's unique fixtures; never reset the database.
    for (const tenantId of tenants) {
      const users = await db.user.findMany({
        where: { tenantId },
        select: { id: true },
      });
      await db.session.deleteMany({
        where: { userId: { in: users.map((u) => u.id) } },
      });
      for (const model of [
      db.transitEvent, db.inventoryEntry, db.inventoryTransit, db.inventoryLayer, db.inventoryDocument, db.procurementShipment, db.orderBudgetEvent,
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
        await model.deleteMany({ where: { tenantId } });
      await db.tenant.delete({ where: { id: tenantId } });
    }
    await app.close();
  }
});
