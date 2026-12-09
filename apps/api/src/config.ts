import { resolve } from "node:path";
export const config = {
  origin: process.env.APP_ORIGIN || "http://127.0.0.1:5173",
  port: Number(process.env.PORT || 3001),
  secure: process.env.SESSION_SECURE === "true",
  storage: resolve(process.env.STORAGE_DIR || "../../.local/uploads"),
};
if (
  process.env.NODE_ENV === "production" &&
  (!config.secure || !config.origin.startsWith("https://"))
)
  throw new Error("Production requires HTTPS and secure session cookies.");
