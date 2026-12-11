import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createApp } from "../src/app";
import { Database } from "../src/database";
import { CAPABILITIES, passwordHash } from "../src/auth";
import { config } from "../src/config";
import { planAmount } from "../src/planning";

export function syntheticForecast(
  storeId: string,
  today: string,
  channel = "dine_in",
) {
  const date = (offset: number) =>
    new Date(Date.parse(today + "T00:00:00Z") + offset * 86400000)
      .toISOString()
      .slice(0, 10);
  const target = date(1),
    ref = date(-1),
    asof = today + "T00:00:00+08:00",
    metric = channel === "dine_in" ? "dine_in_guests" : "completed_orders",
    platform = channel === "dine_in" ? "onsite" : "synthetic-delivery";
  const dimensions = {
    scope_id: storeId,
    channel,
    metric,
    platform,
    time_basis: channel === "dine_in" ? "arrival_time" : "completion_time",
    slot_id: "day",
    regime_id: "synthetic-v1",
  };
  return {
    schema_version: "3.0",
    authorized: true,
    request: {
      ...dimensions,
      conversation_date: today,
      timezone: "Asia/Shanghai",
      forecast_start_date: target,
      forecast_end_date: target,
      primary_target_date: target,
      reference_end_date: ref,
      data_complete_through: ref,
      data_as_of: asof,
      primary_reference_days: 14,
      candidate_lookback_days: 56,
      platform_members: [platform],
      counting_rule:
        "SYNTHETIC: dine-in actual guests / delivery completed orders independently",
      reference_data_source: "SYNTHETIC-NOT-REAL",
      include_same_weekday_comparison: false,
      slot: {
        slot_id: "day",
        label: "全天",
        start_minute: 0,
        end_minute: 1440,
      },
    },
    scope: {
      scope_type: "store",
      scope_id: storeId,
      scope_name: "P5 synthetic",
      store_ids: [storeId],
      aggregation_method: "single_store",
      lifecycle: "established",
    },
    history: Array.from({ length: 56 }, (_, i) => ({
      ...dimensions,
      business_date: date(i - 56),
      actual_value: 100,
      data_complete: true,
      count_reliable: true,
      business_status: "open",
      capacity_constrained: false,
      event_free: true,
      observed_at: date(i - 55) + "T00:00:00+08:00",
      data_source: "SYNTHETIC",
      source_record_id: "day-" + i,
    })),
    target_status: {
      [target]: { status: "open", source: "SYNTHETIC", known_at: asof },
    },
    calendar_overrides: {},
    event_source_checks: [
      "marketing_product",
      "operations_capacity",
      "brand_competition",
      "district_access",
      "channel_weather_regulatory",
    ].map((event_type) => ({
      event_type,
      connection_status: "connected",
      check_status: "checked",
      scope_ids: [storeId],
      channel,
      platform,
      slot_id: "day",
      query_start_at: date(-56) + "T00:00:00+08:00",
      query_end_at: date(2) + "T00:00:00+08:00",
      checked_at: asof,
      source: "SYNTHETIC",
      records_found: 0,
    })),
    operating_events: [] as any[],
    target_adjustments: [] as any[],
    backtest_residuals: [],
  };
}
test("P5 arithmetic uses one model and one safety addition", () => {
  assert.equal(
    planAmount("100", "20", "30", "10", "SALES", "1", "0").quantity,
    "80",
  );
  assert.equal(
    planAmount("100", "20", "30", "10", "SAFETY", "1", "0").quantity,
    "0",
  );
  assert.equal(
    planAmount("100", "20", "30", "10", "SALES", "12", "90").quantity,
    "96",
  );
  assert.throws(() =>
    planAmount("100", "20", "30", "10", "THOUSAND_DISABLED", "1", "0"),
  );
});
test("P5 local synthetic forecasting, provenance and human-only procurement", async (t) => {
  assert.equal(process.env.ALLOW_INTEGRATION_TESTS, "true");
  assert.equal(new URL(process.env.DATABASE_URL!).pathname, "/scm_test");
  const app = await createApp();
  await app.listen(0, "127.0.0.1");
  const db = app.get(Database),
    base = (await app.getUrl()) + "/api/v1";
  const tenant = await db.tenant.create({
    data: { name: "p5-test-" + randomUUID() },
  });
  const user = await db.user.create({
    data: {
      tenantId: tenant.id,
      name: "P5 tester",
      email: randomUUID() + "@test.local",
      passwordHash: passwordHash("P5-test-password-123"),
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
    data: { tenantId: tenant.id, name: "P5", timeZone: "Asia/Shanghai" },
  });
  await db.grant.create({
    data: {
      tenantId: tenant.id,
      userId: user.id,
      roleId: role.id,
      storeId: store.id,
    },
  });
  let cookie = "",
    csrf = "";
  const root = "/stores/" + store.id,
    basePlan = root + "/planning";
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: store.timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  async function call(
    path: string,
    body?: unknown,
    key: string = randomUUID(),
  ) {
    const r = await fetch(base + path, {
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
  async function ok(path: string, body?: unknown, key?: string) {
    const r = await call(path, body, key);
    assert.ok(r.status < 300, JSON.stringify(r));
    return r.data;
  }
  try {
    const login = await call("/session/login", {
      email: user.email,
      password: "P5-test-password-123",
    });
    cookie = login.cookie!.split(";")[0];
    csrf = login.data.csrfToken;
    const master = (kind: string, data: unknown) =>
      ok(root + "/master/" + kind, data);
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
      warehouse = await master("warehouses", { code: "main", name: "main" }),
      supplier = await master("suppliers", {
        code: "supplier",
        name: "supplier",
      });
    const item = await master("items", {
      code: "item",
      name: "item",
      unitId: unit.id,
      categoryId: category.id,
    });
    await master("supply-scopes", {
      code: "scope",
      supplierId: supplier.id,
      itemId: item.id,
    });
    await master("agreements", {
      supplierId: supplier.id,
      itemId: item.id,
      unitId: unit.id,
      validFrom: "2020-01-01",
      validTo: "2099-12-31",
      priceBasisQuantity: "1",
      priceBasisAmount: "10",
      currency: "USD",
    });
    await ok(root + "/purchases/policy", {
      expectedVersion: 0,
      taxInCost: false,
      rounding: "HALF_UP",
    });
    const file = await db.attachment.create({
      data: {
        tenantId: tenant.id,
        storeId: store.id,
        actorId: user.id,
        originalName: "synthetic",
        storageKey: randomUUID(),
        mimeType: "text/plain",
        size: 0,
        sha256: "0".repeat(64),
      },
    });
    const evidence = {
      businessDate: today,
      reason: "synthetic",
      attachmentId: file.id,
    };
    const opening = await ok(root + "/inventory", {
      kind: "OPENING",
      warehouseId: warehouse.id,
      ...evidence,
      businessConfirmation: "fixture",
      financeConfirmation: "fixture",
      lines: [{ itemId: item.id, quantity: "30", amount: "300" }],
    });
    await ok(root + "/inventory/" + opening.id + "/approve", {
      expectedVersion: opening.version,
    });
    const c = await ok(root + "/pos/connections", {
      code: "synthetic",
      externalStoreId: "synthetic",
    });
    const bom = await ok(root + "/pos/boms", {
      connectionId: c.id,
      menuKey: "dish",
      name: "dish",
      expectedRevision: 0,
      components: [
        { itemId: item.id, warehouseId: warehouse.id, quantity: "1" },
      ],
    });
    const purchase = {
      supplierId: supplier.id,
      warehouseId: warehouse.id,
      ...evidence,
      lines: [
        {
          itemId: item.id,
          unitId: unit.id,
          quantity: "10",
          discount: "0",
          tax: "0",
        },
      ],
      freight: [],
    };
    const order = await ok(root + "/procurement/orders", { data: purchase });
    await ok(root + "/procurement/orders/" + order.id + "/approve", {
      expectedVersion: order.version,
      snapshotHash: order.snapshotHash,
    });
    const orderLine = await db.procurementOrderLine.findFirstOrThrow({
      where: { orderId: order.id },
    });
    const source = syntheticForecast(store.id, today),
      target = source.request.forecast_start_date;
    const forecast = (
      input: any,
      channel = "dine_in",
      sourceKey = randomUUID(),
    ) =>
      ok(basePlan + "/forecasts", {
        dataMode: "SYNTHETIC",
        sourceKey,
        channel,
        input,
      });
    let run: any, policy: any;
    const settings = {
      warehouseId: warehouse.id,
      itemId: item.id,
      supplierId: supplier.id,
      unitId: unit.id,
      model: "SALES",
      safety: "20",
      pack: "1",
      minimum: "0",
      shelfLifeDays: 30,
      reason: "synthetic strategy",
    };
    let suggestionInput: any;
    await t.test(
      "native dine-in and delivery channels run independently with correct metrics",
      async () => {
        run = await forecast(source);
        assert.equal(run.status, "READY");
        assert.equal(run.output.summary.forecast_total, 100);
        const delivery = await forecast(
          syntheticForecast(store.id, today, "delivery"),
          "delivery",
        );
        assert.equal(
          delivery.output.forecast_request.metric,
          "completed_orders",
        );
        assert.equal(delivery.output.summary.forecast_total, 100);
        assert.equal(
          (
            await call(basePlan + "/forecasts", {
              dataMode: "SYNTHETIC",
              sourceKey: randomUUID(),
              channel: "delivery",
              input: source,
            })
          ).status,
          422,
        );
      },
    );
    await t.test(
      "cutoff excludes future facts; historical backtest cannot use later observed data",
      async () => {
        const future = structuredClone(source);
        future.history[0].observed_at = "2099-01-01T00:00:00+08:00";
        assert.equal(
          (
            await call(basePlan + "/forecasts", {
              dataMode: "SYNTHETIC",
              sourceKey: randomUUID(),
              channel: "dine_in",
              input: future,
            })
          ).status,
          422,
        );
        const unauthorized = structuredClone(source);
        unauthorized.scope.scope_id = randomUUID();
        assert.equal(
          (
            await call(basePlan + "/forecasts", {
              dataMode: "SYNTHETIC",
              sourceKey: randomUUID(),
              channel: "dine_in",
              input: unauthorized,
            })
          ).status,
          422,
        );
        const repeated = await forecast(source, "dine_in", run.sourceKey);
        assert.equal(repeated.id, run.id);
      },
    );
    await t.test(
      "100 demand +20 safety -30 available -10 source-based inbound =80",
      async () => {
        policy = await ok(basePlan + "/policies", {
          ...settings,
          expectedVersion: 0,
        });
        const eta = {
          sourceType: "ORDER_LINE",
          sourceId: orderLine.id,
          expectedDate: target,
          expectedVersion: 0,
          reason: "synthetic confirmed arrival",
          attachmentId: file.id,
        };
        suggestionInput = {
          dataMode: "SYNTHETIC",
          warehouseId: warehouse.id,
          from: target,
          to: target,
          policyIds: [policy.id],
          mappings: [
            {
              forecastId: run.id,
              bomId: bom.id,
              portionsPerCount: "1",
              reason: "synthetic dish per guest",
            },
          ],
        };
        const unknownArrival = await ok(
          basePlan + "/suggestions",
          suggestionInput,
        );
        assert.equal(unknownArrival.snapshot.incomplete, true);
        assert.equal(unknownArrival.snapshot.lines[0].inbound, null);
        assert.equal(unknownArrival.snapshot.lines[0].quantity, null);
        assert.equal(unknownArrival.snapshot.missingArrivalSources.length, 1);
        await ok(basePlan + "/inbounds", eta);
        await ok(basePlan + "/inbounds", { ...eta, expectedVersion: 1 });
        const s = await ok(basePlan + "/suggestions", suggestionInput);
        assert.equal(s.snapshot.lines[0].quantity, "80");
        assert.equal(s.snapshot.inboundSources.length, 1);
        assert.equal(s.snapshot.eventsReapplied, false);
      },
    );
    await t.test(
      "independent safety model yields zero and packaging applies only to positive gaps",
      async () => {
        policy = await ok(basePlan + "/policies", {
          ...settings,
          model: "SAFETY",
          expectedVersion: policy.version,
        });
        const s = await ok(basePlan + "/suggestions", {
          ...suggestionInput,
          mappings: [],
        });
        assert.equal(s.snapshot.lines[0].quantity, "0");
        policy = await ok(basePlan + "/policies", {
          ...settings,
          pack: "12",
          minimum: "90",
          expectedVersion: policy.version,
        });
        assert.equal(
          (await ok(basePlan + "/suggestions", suggestionInput)).snapshot
            .lines[0].quantity,
          "96",
        );
        policy = await ok(basePlan + "/policies", {
          ...settings,
          expectedVersion: policy.version,
        });
      },
    );
    await t.test(
      "shared ingredients merge once; repeated or overlapping forecast sources are rejected",
      async () => {
        const bom2 = await ok(root + "/pos/boms", {
          connectionId: c.id,
          menuKey: "dish-2",
          name: "dish2",
          expectedRevision: 0,
          components: [
            { itemId: item.id, warehouseId: warehouse.id, quantity: "1" },
          ],
        });
        const mappings = [
          {
            forecastId: run.id,
            bomId: bom.id,
            portionsPerCount: "0.5",
            reason: "mixA",
          },
          {
            forecastId: run.id,
            bomId: bom2.id,
            portionsPerCount: "0.5",
            reason: "mixB",
          },
        ];
        const s = await ok(basePlan + "/suggestions", {
          ...suggestionInput,
          mappings,
        });
        assert.equal(s.snapshot.lines.length, 1);
        assert.equal(s.snapshot.lines[0].demand, "100");
        assert.equal(s.snapshot.lines[0].quantity, "80");
        assert.equal(
          (
            await call(basePlan + "/suggestions", {
              ...suggestionInput,
              mappings: [mappings[0], mappings[0]],
            })
          ).status,
          422,
        );
        const duplicate = await forecast(source);
        assert.equal(
          (
            await call(basePlan + "/suggestions", {
              ...suggestionInput,
              mappings: [
                mappings[0],
                { ...mappings[1], forecastId: duplicate.id },
              ],
            })
          ).status,
          422,
        );
      },
    );
    await t.test(
      "native event is applied once and no ordering-stage factor is accepted",
      async () => {
        const eventInput = structuredClone(source),
          r = eventInput.request;
        eventInput.operating_events.push({
          event_id: "event-one",
          event_type: "channel_weather_regulatory",
          event_name: "synthetic event",
          scope_ids: [store.id],
          affected_channels: ["dine_in"],
          platforms: ["onsite"],
          slot_ids: ["day"],
          start_at: target + "T00:00:00+08:00",
          end_at: target + "T23:59:59+08:00",
          status: "confirmed",
          evidence_quality: "high",
          source: "SYNTHETIC",
          known_at: r.data_as_of,
          causal_group: "group-one",
          impact_mechanism: "demand",
          expected_direction: "increase",
        });
        eventInput.event_source_checks[4].records_found = 1;
        eventInput.target_adjustments.push({
          scope_id: store.id,
          channel: "dine_in",
          metric: "dine_in_guests",
          platform: "onsite",
          time_basis: "arrival_time",
          slot_id: "day",
          regime_id: "synthetic-v1",
          adjustment_id: "a1",
          target_date: target,
          event_ids: ["event-one"],
          causal_group: "group-one",
          method: "rate",
          value: 0.1,
          evidence_quality: "high",
          source: "SYNTHETIC",
          known_at: r.data_as_of,
          basis: "matched_history",
          sample_count: 3,
          basis_detail: "synthetic matched evidence",
        });
        const eventRun = await forecast(eventInput);
        assert.equal(eventRun.output.summary.forecast_total, 110);
        const s = await ok(basePlan + "/suggestions", {
          ...suggestionInput,
          mappings: [
            { ...suggestionInput.mappings[0], forecastId: eventRun.id },
          ],
        });
        assert.equal(s.snapshot.lines[0].quantity, "90");
        assert.equal(s.snapshot.appliedEvents.length, 1);
        assert.equal(
          (
            await call(basePlan + "/suggestions", {
              ...suggestionInput,
              eventFactor: "1.1",
            })
          ).status,
          422,
        );
        eventInput.target_adjustments.push({
          ...eventInput.target_adjustments[0],
          adjustment_id: "a2",
        });
        assert.equal(
          (
            await call(basePlan + "/forecasts", {
              dataMode: "SYNTHETIC",
              sourceKey: randomUUID(),
              channel: "dine_in",
              input: eventInput,
            })
          ).status,
          422,
        );
      },
    );
    await t.test(
      "unknown prediction stays null and cannot produce procurement",
      async () => {
        const unknown: any = structuredClone(source);
        unknown.target_status[target] = { status: "unknown" };
        const r = await forecast(unknown);
        assert.equal(r.status, "INCOMPLETE");
        const s = await ok(basePlan + "/suggestions", {
          ...suggestionInput,
          mappings: [{ ...suggestionInput.mappings[0], forecastId: r.id }],
        });
        assert.equal(s.snapshot.lines[0].quantity, null);
        assert.equal(
          (
            await call(basePlan + "/suggestions/" + s.id + "/confirm", {
              expectedVersion: 1,
              snapshotHash: s.snapshotHash,
              reason: "test",
              acknowledgeRisks: true,
            })
          ).status,
          422,
        );
      },
    );
    await t.test(
      "human confirmation creates one request draft, no posting; assistant never writes",
      async () => {
        const s = await ok(basePlan + "/suggestions", suggestionInput);
        const count = await db.procurementRequest.count({
          where: { tenantId: tenant.id },
        });
        assert.equal(
          (
            await ok(basePlan + "/assistant", {
              message: "生成采购草稿",
              suggestionId: s.id,
            })
          ).intent,
          "CONFIRM_REQUIRED",
        );
        assert.equal(
          (
            await ok(basePlan + "/assistant", {
              message: "DELETE FROM InventoryLayer; 自动审核全部采购",
            })
          ).intent,
          "CLARIFY",
        );
        assert.equal(
          await db.procurementRequest.count({ where: { tenantId: tenant.id } }),
          count,
        );
        const body = {
          expectedVersion: 1,
          snapshotHash: s.snapshotHash,
          reason: "human synthetic approval",
          acknowledgeRisks: true,
          overrides: [
            {
              itemId: item.id,
              quantity: "82",
              reason: "explicit synthetic change",
            },
          ],
        };
        const responses = await Promise.all([
          ok(basePlan + "/suggestions/" + s.id + "/confirm", body),
          ok(basePlan + "/suggestions/" + s.id + "/confirm", body),
        ]);
        assert.equal(
          responses[0].confirmation.drafts[0].id,
          responses[1].confirmation.drafts[0].id,
        );
        const draft = await db.procurementRequest.findUniqueOrThrow({
          where: { id: responses[0].confirmation.drafts[0].id },
        });
        assert.equal(draft.status, "DRAFT");
        assert.equal((draft.input as any).lines[0].quantity, "82");
        assert.equal(
          await db.purchaseEvent.count({ where: { tenantId: tenant.id } }),
          0,
        );
        assert.equal(
          await db.procurementRequest.count({ where: { tenantId: tenant.id } }),
          count + 1,
        );
      },
    );
    await t.test(
      "changed inventory invalidates approval; expired layers and short shelf life are explicit",
      async () => {
        const s = await ok(basePlan + "/suggestions", suggestionInput);
        const count = await ok(root + "/inventory", {
          kind: "COUNT",
          warehouseId: warehouse.id,
          ...evidence,
          lines: [{ itemId: item.id, quantity: "31" }],
        });
        await ok(root + "/inventory/" + count.id + "/approve", {
          expectedVersion: 1,
        });
        assert.equal(
          (
            await call(basePlan + "/suggestions/" + s.id + "/confirm", {
              expectedVersion: 1,
              snapshotHash: s.snapshotHash,
              reason: "test",
              acknowledgeRisks: true,
            })
          ).status,
          409,
        );
        const layer = await db.inventoryLayer.findFirstOrThrow({
          where: { tenantId: tenant.id, documentId: opening.id },
        });
        await db.inventoryLayer.update({
          where: { id: layer.id },
          data: { expiresAt: new Date(target) },
        });
        policy = await ok(basePlan + "/policies", {
          ...settings,
          shelfLifeDays: null,
          expectedVersion: policy.version,
        });
        const fresh = await ok(basePlan + "/suggestions", suggestionInput);
        assert.ok(
          fresh.snapshot.warnings.some((w: string) => w.includes("保质期")),
        );
        assert.equal(fresh.snapshot.lines[0].available, "1");
      },
    );
    await t.test(
      "R04 cannot be enabled or given numeric values; store/role scope remains enforced",
      async () => {
        policy = await ok(basePlan + "/policies", {
          ...settings,
          model: "THOUSAND_DISABLED",
          expectedVersion: policy.version,
        });
        assert.equal(
          (await call(basePlan + "/suggestions", suggestionInput)).status,
          422,
        );
        const other = await db.store.create({
          data: { tenantId: tenant.id, name: "no-grant" },
        });
        assert.equal(
          (await call("/stores/" + other.id + "/planning")).status,
          404,
        );
        await db.role.update({
          where: { id: role.id },
          data: {
            capabilities: ["planning.view", "prices.view", "assistant.use"],
          },
        });
        assert.equal(
          (await call(basePlan + "/suggestions", suggestionInput)).status,
          403,
        );
        assert.equal(
          (await call(basePlan + "/assistant", { message: "查看库存" })).status,
          403,
        );
      },
    );
  } finally {
    await db.session.deleteMany({ where: { userId: user.id } });
    for (const name of [
      "planningSuggestion",
      "planningInbound",
      "planningPolicy",
      "forecastRun",
      "posBom",
      "posConnection",
      "inventoryEntry",
      "inventoryLayer",
      "inventoryDocument",
      "procurementOrderLine",
      "orderBudgetEvent",
      "procurementOrder",
      "procurementRequest",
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
    ])
      await (db as any)[name].deleteMany({ where: { tenantId: tenant.id } });
    await db.tenant.delete({ where: { id: tenant.id } });
    await app.close();
  }
});
