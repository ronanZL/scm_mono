// Fault injection exists only in the test worker, never in production routes.
import { createApp } from "../../src/app";
import { InventoryEngine } from "../../src/inventory-engine";
import { MasterService } from "../../src/master";
async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    process.env.ALLOW_INTEGRATION_TESTS !== "true" ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/scm_test"
  )
    throw new Error("Test database only");
  const [documentId, mode] = process.argv.slice(2);
  const app = await createApp();
  if (mode === "before-commit") {
    const engine = app.get(InventoryEngine),
      entry = engine.entry.bind(engine);
    engine.entry = async (...args: Parameters<InventoryEngine["entry"]>) => {
      const result = await entry(...args);
      if (args[1].documentId === documentId) {
        process.send?.({ stage: "checkpoint" });
        await new Promise(() => {});
      }
      return result;
    };
  }
  if (mode === "after-commit") {
    const ops = app.get(MasterService),
      original = ops.operation.bind(ops);
    ops.operation = async (
      ...args: Parameters<MasterService["operation"]>
    ): Promise<any> => {
      const result = await original(...args);
      const body = args[3] as any;
      if (
        body.documentId === documentId &&
        body.action === "inventory.approve"
      ) {
        process.send?.({ stage: "checkpoint" });
        await new Promise(() => {});
      }
      return result;
    };
  }
  await app.listen(0, "127.0.0.1");
  process.send?.({ stage: "ready", url: await app.getUrl() });
}
main().catch(() => process.exit(1));
