import { PrismaClient } from "@prisma/client";
import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { CAPABILITIES, passwordHash } from "./auth";
const db = new PrismaClient();
async function main() {
  if (await db.tenant.count()) {
    console.log("Database already initialized; no records changed.");
    return;
  }
  const password = randomBytes(24).toString("base64url");
  const email = "owner@scm.local";
  await db.$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: { name: "SCM 本地开发商家" },
    });
    const store = await tx.store.create({
      data: {
        tenantId: tenant.id,
        name: "本地门店",
        currency: "USD",
        timeZone: "America/New_York",
      },
    });
    const user = await tx.user.create({
      data: {
        tenantId: tenant.id,
        email,
        name: "本地管理员",
        passwordHash: passwordHash(password),
      },
    });
    const role = await tx.role.create({
      data: {
        tenantId: tenant.id,
        name: "老板",
        capabilities: [...CAPABILITIES],
      },
    });
    await tx.grant.create({
      data: {
        tenantId: tenant.id,
        userId: user.id,
        storeId: store.id,
        roleId: role.id,
      },
    });
  });
  const target = resolve("../../.local");
  await mkdir(target, { recursive: true });
  await writeFile(
    resolve(target, "bootstrap.json"),
    JSON.stringify({ email, password }, null, 2),
    { mode: 0o600, flag: "wx" },
  );
  console.log(
    "Initialized local tenant/store. Credentials saved to .local/bootstrap.json (gitignored).",
  );
}
main()
  .catch(() => {
    console.error("Bootstrap failed; inspect database state before retry.");
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
