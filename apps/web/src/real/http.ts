import type {
  SessionView,
  Resource,
  VersionedRecord,
  ListResult,
} from "../../../../packages/contracts";
const base = "/api/v1";
let csrf = "";
export class ApiFailure extends Error {
  constructor(
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData))
    headers.set("Content-Type", "application/json");
  if (options.method && options.method !== "GET")
    headers.set("X-CSRF-Token", csrf);
  const response = await fetch(base + path, {
    ...options,
    headers,
    credentials: "same-origin",
  });
  if (!response.ok) {
    const error = await response
      .json()
      .catch(() => ({ code: "NETWORK_ERROR", message: "服务暂不可用" }));
    if (response.status === 401) {
      csrf = "";
      window.dispatchEvent(new Event("scm-session-expired"));
    }
    throw new ApiFailure(error.code, error.message || "请求失败");
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export async function session() {
  const value = await request<SessionView>("/session");
  csrf = value.csrfToken;
  return value;
}
export async function login(email: string, password: string) {
  const value = await request<SessionView>("/session/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  csrf = value.csrfToken;
  return value;
}
export async function logout() {
  await request("/session/logout", { method: "POST" });
  csrf = "";
}
export async function list(store: string, kind: Resource) {
  let cursor: string | null = null;
  const rows: VersionedRecord[] = [];
  do {
    const result: ListResult = await request(
      "/stores/" +
        store +
        "/master/" +
        kind +
        "?limit=100" +
        (cursor ? "&cursor=" + cursor : ""),
    );
    rows.push(...result.items);
    cursor = result.nextCursor;
  } while (cursor);
  return rows;
}
export const command = <T>(path: string, body: unknown, method = "POST") =>
  request<T>(path, {
    method,
    headers: { "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify(body),
  });
