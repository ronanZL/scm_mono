import { describe, expect, it } from "vitest";
import { DemoAgentTransport, type AgentContext } from "../src/api/agent";
import { MockTransport } from "../src/mocks/transport";

const context: AgentContext = {
  pathname: "/dashboard",
  search: "",
  locale: "zh-CN",
};
const filter = { from: "2026-10-03", to: "2026-12-01", page: 1, pageSize: 50 };
const setup = () => {
  const api = new MockTransport(undefined, 0);
  return { api, agent: new DemoAgentTransport(api) };
};

describe("local agent business operations", () => {
  it("reads current metrics without changing data", async () => {
    const { api, agent } = setup();
    const revision = api.revision();
    expect((await agent.send("查看经营概览", context)).text).toContain(
      "$1,100.00",
    );
    expect(api.revision()).toBe(revision);
  });
  it("creates only after confirmation and rejects duplicate execution", async () => {
    const { api, agent } = setup();
    const before = (await api.listInvoices(filter)).total;
    const reply = await agent.send("创建示例发票", context);
    expect((await api.listInvoices(filter)).total).toBe(before);
    const result = await reply.proposal!.execute();
    expect((await api.listInvoices(filter)).total).toBe(before + 1);
    const id = result.link!.to.split("/").at(-1)!;
    expect((await api.getInvoice(id)).status).toBe("NEEDS_REVIEW");
    await expect(reply.proposal!.execute()).rejects.toThrow();
    expect((await api.listInvoices(filter)).total).toBe(before + 1);
  });
  it("binds rename to the previewed record and preserves the other fields", async () => {
    const { api, agent } = setup();
    const before = await api.getInvoice("INV-DEMO-001");
    const reply = await agent.send("把当前发票号改为 TEST-2026", {
      ...context,
      pathname: "/invoices/INV-DEMO-001",
    });
    expect((await api.getInvoice(before.id)).number).toBe(before.number);
    await reply.proposal!.execute();
    const after = await api.getInvoice(before.id);
    expect(after.number).toBe("TEST-2026");
    expect(after.total).toBe(before.total);
    expect(after.lines).toEqual(before.lines);
    expect(after.status).toBe("NEEDS_REVIEW");
  });
  it("invalidates a confirmation after demo reset", async () => {
    const { api, agent } = setup();
    const reply = await agent.send("把当前发票号改为 TEST-2026", {
      ...context,
      pathname: "/invoices/INV-DEMO-001",
    });
    await api.reset();
    await expect(reply.proposal!.execute()).rejects.toMatchObject({
      code: "VERSION_CONFLICT",
    });
    expect((await api.getInvoice("INV-DEMO-001")).number).toBe("INV-DEMO-001");
  });
  it("does not interpret negated or unsupported commands as writes", async () => {
    const { api, agent } = setup();
    const revision = api.revision();
    for (const text of [
      "不要创建示例发票",
      "删除全部发票",
      "创建示例发票然后删除",
      "do not create sample invoice",
    ]) {
      expect((await agent.send(text, context)).proposal).toBeUndefined();
    }
    expect(api.revision()).toBe(revision);
  });
  it("surfaces save failure without claiming success or changing the record", async () => {
    const { api, agent } = setup();
    const reply = await agent.send("把当前发票号改为 TEST-FAIL", {
      ...context,
      pathname: "/invoices/INV-DEMO-001",
    });
    api.failNextSave();
    await expect(reply.proposal!.execute()).rejects.toMatchObject({
      code: "SAVE_FAILED",
    });
    expect((await api.getInvoice("INV-DEMO-001")).number).toBe("INV-DEMO-001");
  });
  it("supports language confirmation and generates a digest through the business API", async () => {
    const { api, agent } = setup();
    const language = await agent.send("切换英文", context);
    expect((await language.proposal!.execute()).locale).toBe("en-US");
    const digest = await agent.send("生成每日摘要", context);
    await digest.proposal!.execute();
    expect(await api.listDigests("2026-12-01")).toHaveLength(1);
  });
});
