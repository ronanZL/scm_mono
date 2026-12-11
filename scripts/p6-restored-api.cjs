// Local isolated restore smoke server; never listens beyond loopback.
const { resolve, relative } = require("node:path");
const url = new URL(process.env.DATABASE_URL || "");
const parent = resolve(__dirname, "../.local/p6-recovery"),
  storage = resolve(process.env.STORAGE_DIR || "");
if (
  url.hostname !== "127.0.0.1" ||
  url.port !== "55433" ||
  url.pathname !== "/scm_dev" ||
  relative(parent, storage).startsWith("..") ||
  !process.send
)
  throw new Error("Isolated recovery server only");
require("../apps/api/dist/src/app.js")
  .createApp()
  .then(async (app) => {
    await app.listen(0, "127.0.0.1");
    process.send({ url: await app.getUrl() });
  })
  .catch(() => process.exit(1));
