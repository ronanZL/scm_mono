# P1已实现接口

日期2026-12-09；前缀/api/v1。以下是实际接口；采购等后续契约仍见api-contracts.md草案。

| 方法/路径 | 行为 |
|---|---|
| GET /health | 数据库连通检查 |
| POST /session/login | email/password，设置HttpOnly cookie，返回用户、商家、授权门店及csrfToken |
| GET /session | 刷新会话和权限 |
| POST /session/logout | 撤销当前会话 |
| POST /session/password | currentPassword/newPassword，改密后撤销全部会话 |
| GET /stores/:storeId/master/:kind | cursor/limit，返回items/nextCursor |
| POST /stores/:storeId/master/:kind | 新增，Idempotency-Key必填 |
| PATCH /stores/:storeId/master/:kind/:id | {expectedVersion,data}，Idempotency-Key必填 |
| GET /stores/:storeId/audit | 最近100条，要求audit.view及prices.view/budget.view |
| GET /stores/:storeId/readiness | P1阶段及未开启过账状态 |
| GET /stores/:storeId/security | 商家用户/角色与当前店授权 |
| POST /stores/:storeId/security/roles | name/capabilities创建角色 |
| POST /stores/:storeId/security/users | name/email/password创建账号 |
| POST /stores/:storeId/security/grants | userId/roleId/remove，当前门店授权/撤销，禁止自改 |
| POST /stores/:storeId/security/stores | name/currency/timeZone新店，创建人继承当前店角色 |
| POST /stores/:storeId/attachments | multipart file，PDF/PNG/JPEG <=5MB |
| GET /stores/:storeId/attachments | 最近100条元信息 |
| GET /stores/:storeId/attachments/:id | 经鉴权直接下载，无公开URL |

kind为warehouses、units、categories、items、conversions、suppliers、supply-scopes、agreements、budgets。
字段以apps/api/src/schemas.ts为准；数量/金额字符串；协议日期YYYY-MM-DD，起止含当天。
所有写请求要求匹配APP_ORIGIN；登录以外还需会话及X-CSRF-Token。
security写接口同样要求Idempotency-Key，角色能力枚举见packages/contracts。
附件上传目前不提供自动幂等重试，前端无自动重试；不把其类比为库存/财务生效接口。
服务端从会话取tenantId，客户端不能指定/覆盖。不存在或无授权门店统一404。
成功响应X-Request-Id头；错误对象code/message/requestId，可含fieldErrors。POST默认201，PATCH200。
