# P0 API契约草案

> P1更新：以下保留P0设计草案与后续业务目标。当前已实现内容、差异及验证以[P1执行记录](./P1_EXECUTION.md)、[实际接口](./p1-api.md)为准；不得把后续采购接口视为已实现。

日期2026-12-09；尚无正式服务端，路径用于P1接口评审，不声称可调用。与现有DemoApi分开。

## 通用约定
- 前缀/api/v1；会话认证，tenant从可信会话推导，不能靠请求体选择商家。storeId校验用户范围。
- ID为不透明字符串，decimal为字符串，如quantity="6.000000"、amount="71.00"。日期YYYY-MM-DD，时间RFC3339；currency显式。
- 查询分页cursor/limit，返回items、nextCursor；排序必须确定。附件使用经授权短期URL，禁止裸公开对象路径。
- 变更命令携带Idempotency-Key及expectedVersion；请求哈希不同返回冲突；重复相同命令返回原结果。具体保留期由工程方案确定，不能过早清除导致重复实账。
- 响应含id/version/status、sourceReferences和requestId；错误含code/message/fieldErrors/requestId，不泄露其他商家记录。
- 主要错误：VALIDATION_ERROR(422)、UNAUTHORIZED(401)、FORBIDDEN(403)、NOT_FOUND(404)、VERSION_CONFLICT/IDEMPOTENCY_CONFLICT/DEPENDENCY_CONFLICT(409)、INSUFFICIENT_STOCK/BUDGET_EXCEEDED/AGREEMENT_NOT_VALID/RULE_NOT_CONFIRMED(422)。
- 不提供生产reset/failNextSave/setSyncOutcome等Demo操作。

## 首批端点与能力
| 路径/动作 | 能力 | 副作用 |
|---|---|---|
| GET /session, /stores, /warehouses | view scope | 只读范围数据 |
| GET/POST /items, /suppliers, /agreements, /budgets | masterdata.manage / budget.manage | 有版本与审计；预算单独能力 |
| POST /purchase-inbounds | receiving.create | 手工采购入库草稿 |
| POST /purchase-inbounds/{id}/submit, /approve | receiving.submit / receiving.approve | approve原子入库/应付/预算 |
| POST /purchase-inbounds/{id}/reverse | receiving.reverse | 依赖校验及反向流水，保留付款 |
| POST /purchase-requests, /purchase-orders | purchasing.create | 复杂流程草稿 |
| POST /purchase-orders/{id}/approve, /cancel-remaining | purchasing.approve / purchasing.cancel | 占用/释放预算 |
| POST /receipts, /receipts/{id}/complete, /receipts/{id}/reverse | receiving.* | 生成库存生效与应付；不能直改生成库存单 |
| POST /purchase-returns/{id}/complete | return.approve | 原单原退减少库存/应付 |
| GET /payables, /payables/{id} | payables.view | 来源与余额，不因付款降低原应付 |
| POST /payables/{id}/payments, /refunds | payments.record / refunds.record | 登记线下已成功事实 |
| POST /payments/{id}/corrections | payments.correct | 误记冲销，不假装退款 |
| POST /attachments, /invoices, /invoices/{id}/links | attachments.upload / invoices.manage | 凭证关联，不形成采购应付 |
| POST /counts/{id}/approve, /stock-issues/{id}/approve | inventory.count/issue.approve | 原子盘差或出库 |
| POST /transfers/{id}/ship, /receive | transfer.ship/receive | 两侧权限，成本/在途流转 |
| GET /operations/{operationId} | original action scope | 网络中断查询原执行结果 |
| GET /jobs/{id}, /consumption-exceptions | integrations.view | 错误可追踪，不暴露密钥 |
| POST /recommendations/{id}/confirm | recommendations.confirm | 人确认形成草稿，幂等 |

## 直接入库草稿示例
```json
{
  "storeId": "store-a",
  "warehouseId": "warehouse-kitchen",
  "supplierId": "supplier-a",
  "businessDate": "2026-12-09",
  "currency": "USD",
  "lines": [
    {
      "lineId": "line-1",
      "itemId": "potato",
      "purchaseUnitId": "kg",
      "quantity": "10.000000",
      "agreementVersionId": "agreement-v1"
    }
  ]
}
```
价格/税费取值按批准策略由后端确认；客户端可提交输入与依据供校验，但不能用自身算出的budgetUsed/stockCost直接覆盖服务器。
审核命令体：{"expectedVersion":1}，Idempotency-Key为本次用户操作标识。示例不指定待确认R01/R02/R05计算结果。

## 后续契约
POS接口依实际上游样例定义外部ID/版本/退款；预测输入分别用堂食人次与外卖完成订单，不统一伪造people字段。
P1将此草案转成schema/OpenAPI及contracts类型，并做请求校验；不从Prisma实体直接暴露公共接口。
