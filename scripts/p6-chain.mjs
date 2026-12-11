// Cross-phase acceptance on the uniquely identified disposable P5 fixture only.
import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { localUrl } from "./p6-audit.mjs";
localUrl(process.env.DATABASE_URL);
if (new URL(process.env.DATABASE_URL).pathname !== "/scm_dev")
  throw new Error("Local demo only");
const state = JSON.parse(
    await readFile(new URL("../.local/p5-demo.json", import.meta.url), "utf8"),
  ),
  db = new PrismaClient();
let cookie = "",
  csrf = "";
const origin = process.env.APP_ORIGIN || "http://127.0.0.1:5173";
async function send(path, body, key = randomUUID()) {
  const response = await fetch("http://127.0.0.1:3001/api/v1" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      cookie,
      origin,
      "x-csrf-token": csrf,
      "idempotency-key": key,
      "content-type": "application/json",
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json();
  assert.ok(response.ok, JSON.stringify(data));
  if (path === "/session/login") {
    cookie = response.headers.get("set-cookie").split(";")[0];
    csrf = data.csrfToken;
  }
  return data;
}
try {
  const tenant = await db.tenant.findUniqueOrThrow({
    where: { id: state.tenantId },
  });
  assert.equal(tenant.name, state.tenantName);
  assert.ok(tenant.name.startsWith("P5 synthetic demo "));
  await send("/session/login", {
    email: state.email,
    password: state.password,
  });
  const root = "/stores/" + state.storeId,
    plan = root + "/planning",
    proc = root + "/procurement",
    pos = root + "/pos";
  const suggestion = await db.planningSuggestion.findUniqueOrThrow({
    where: { id: state.suggestionId },
  });
  assert.equal(
    suggestion.status,
    "DRAFT",
    "Create a fresh synthetic fixture for this rehearsal",
  );
  const confirmed = await send(
    plan + "/suggestions/" + suggestion.id + "/confirm",
    {
      expectedVersion: suggestion.version,
      snapshotHash: suggestion.snapshotHash,
      reason: "P6 synthetic full-chain manual confirmation",
      acknowledgeRisks: true,
    },
  );
  const request = await db.procurementRequest.findUniqueOrThrow({
    where: { id: confirmed.confirmation.drafts[0].id },
  });
  assert.equal(request.status, "DRAFT");
  await send(proc + "/requests/" + request.id + "/approve", {
    expectedVersion: request.version,
  });
  const order = await send(proc + "/orders", {
    requestId: request.id,
    data: request.input,
  });
  await send(proc + "/orders/" + order.id + "/approve", {
    expectedVersion: order.version,
    snapshotHash: order.snapshotHash,
  });
  const detail = await send(proc + "/orders/" + order.id);
  assert.equal(detail.reserved, "800");
  const attachment = await db.attachment.findFirstOrThrow({
      where: { tenantId: tenant.id },
    }),
    today = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Shanghai",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  const evidence = {
    businessDate: today,
    reason: "P6 synthetic receipt/payment evidence",
    attachmentId: attachment.id,
  };
  const receiptBody = {
      ...evidence,
      expectedVersion: detail.version,
      lines: [{ lineId: detail.lines[0].id, quantity: "80" }],
      freight: [],
    },
    receiptKey = randomUUID();
  const receipt = await send(
    proc + "/orders/" + order.id + "/receive",
    receiptBody,
    receiptKey,
  );
  assert.equal(
    (
      await send(
        proc + "/orders/" + order.id + "/receive",
        receiptBody,
        receiptKey,
      )
    ).id,
    receipt.id,
  );
  assert.equal((await send(proc + "/orders/" + order.id)).reserved, "0");
  const purchase = await send(root + "/purchases/" + receipt.id);
  await send(root + "/purchases/" + receipt.id + "/payments", {
    ...evidence,
    expectedVersion: purchase.version,
    kind: "PAYMENT",
    amount: "50",
  });
  const balance = await send(root + "/purchases/" + receipt.id);
  assert.equal(balance.payable, "800");
  assert.equal(balance.outstanding, "750");
  const connection = await db.posConnection.findFirstOrThrow({
    where: { tenantId: tenant.id },
  });
  const batch = await send(pos + "/connections/" + connection.id + "/batches", {
    sourceBatchId: "p6-chain-sale",
    expectedCursor: null,
    nextCursor: "p6-page-1",
    events: [
      {
        eventId: "p6-chain-v1",
        payload: {
          contract: "scm-pos-v1",
          externalStoreId: "synthetic",
          orderId: "p6-chain-sale",
          sourceVersion: 1,
          sourceUpdatedAt: new Date().toISOString(),
          businessDate: today,
          currency: "USD",
          status: "COMPLETED",
          lines: [
            {
              lineId: "p6-line",
              menuKey: "dish",
              quantity: "5",
              preparedQuantity: "5",
              gross: "100",
              discount: "0",
              refund: "0",
              tax: "0",
              tip: "0",
            },
          ],
        },
      },
    ],
  });
  const saleId = batch.events[0].orderId;
  await send(pos + "/orders/" + saleId + "/process", { expectedVersion: 1 });
  await send(pos + "/orders/" + saleId + "/process", { expectedVersion: 1 });
  const summary = await send(pos + "/summary?from=" + today + "&to=" + today);
  assert.equal(summary.netRevenue, "100");
  assert.equal(summary.recordedCost, "50");
  assert.equal(summary.grossProfit, "50");
  assert.equal(summary.incomplete, false);
  const stock = await db.inventoryLayer.aggregate({
    where: { tenantId: tenant.id },
    _sum: { remaining: true, remainingCost: true },
  });
  assert.equal(stock._sum.remaining.toString(), "105");
  assert.equal(stock._sum.remainingCost.toString(), "1050");
  await send("/session/logout", {});
  const report = {
    passed: true,
    mode: "SYNTHETIC_ONLY",
    chain: [
      "forecast100",
      "suggest80",
      "human-confirm-request",
      "approve-request",
      "approve-order800",
      "receive80-once",
      "payment50-outstanding750",
      "pos5-fifo-cost50",
      "profit50-stock105",
    ],
    realPosIntegrationVerified: false,
    productionReady: false,
  };
  await writeFile(
    new URL("../.local/p6-chain.json", import.meta.url),
    JSON.stringify(report, null, 2),
  );
  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.$disconnect();
}
