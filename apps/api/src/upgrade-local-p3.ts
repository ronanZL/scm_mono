import { PrismaClient } from "@prisma/client";
import { CAPABILITIES } from "./auth";
// Explicit local-development upgrade only; never broaden customer roles implicitly.
const url = new URL(process.env.DATABASE_URL || "");
if (
  process.env.NODE_ENV === "production" ||
  url.hostname !== "127.0.0.1" ||
  url.port !== "55432" ||
  url.pathname !== "/scm_dev"
)
  throw new Error("Only the project-local scm_dev database is allowed");
const db = new PrismaClient();
async function main() {
  const owner = await db.user.findUnique({
    where: { email: "owner@scm.local" },
  });
  if (!owner) throw new Error("Local bootstrap owner not found");
  const tenant = await db.tenant.findUnique({ where: { id: owner.tenantId } });
  if (tenant?.name !== "SCM 本地开发商家")
    throw new Error("Not the local bootstrap tenant");
  await db.$transaction(async (tx) => {
    const grants = await tx.grant.findMany({
      where: { tenantId: owner.tenantId, userId: owner.id },
    });
    const added = CAPABILITIES.filter(
      (c) =>
        c.startsWith("purchase.") ||
        c === "payments.record" ||
        c.startsWith("inventory.") ||
        c === "procurement.manage",
    );
    const oldCapabilities = CAPABILITIES.filter(
      (c) =>
        !added.includes(c) &&
        !c.startsWith("pos.") &&
        !c.startsWith("planning.") &&
        c !== "assistant.use",
    );
    for (const roleId of new Set(grants.map((g) => g.roleId))) {
      const role = await tx.role.findUniqueOrThrow({ where: { id: roleId } });
      if (
        role.name !== "老板" ||
        !oldCapabilities.every((c) => role.capabilities.includes(c))
      )
        continue;
      if (added.every((c) => role.capabilities.includes(c))) continue;
      const result = await tx.role.update({
        where: { id: roleId },
        data: {
          capabilities: [...new Set([...role.capabilities, ...added])],
          version: { increment: 1 },
        },
      });
      for (const grant of grants.filter((g) => g.roleId === roleId))
        await tx.auditEvent.create({
          data: {
            tenantId: owner.tenantId,
            storeId: grant.storeId,
            actorId: owner.id,
            action: "local.p3.access.upgrade",
            entityId: roleId,
            before: role,
            after: result,
          },
        });
    }
  });
  console.log(
    "Local bootstrap owner P3 access checked; custom roles unchanged.",
  );
}
main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
