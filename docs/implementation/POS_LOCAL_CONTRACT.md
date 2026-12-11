# P4 内部规范事件契约

本契约是本地实现的输入边界，不是任何POS供应商的官方字段声明。当前 LOCAL_CONTRACT 连接不能标记为真实接入已验证；不得向此接口传凭据、顾客身份、支付卡等与耗料无关的数据。

## 接口及授权

路径前缀 `/api/v1/stores/:storeId/pos`。使用当前一期Session、同源Origin和CSRF；写请求提供 `Idempotency-Key`，库存仍由服务端事务控制。

| 方法/路径 | 能力和作用 |
| --- | --- |
| GET / | pos.view + prices.view；连接、最近100条订单/事件/成本卡/退库 |
| GET /summary?from=YYYY-MM-DD&to=YYYY-MM-DD | 净收入、已记录成本、完整性、毛利和库存差异；最多366天 |
| POST /connections | pos.configure；code、externalStoreId，禁止同店重复映射同一外部门店 |
| POST /boms | pos.configure；connectionId、menuKey、name、expectedRevision、components |
| POST /connections/:id/batches | pos.sync；原始批次及事件落库、规范化、游标推进，不直接扣库存 |
| GET /orders/:id | 销售行、原始耗料分配与稳定退款明细 |
| POST /orders/:id/process | pos.process；expectedVersion；逐销售行扣料或补扣，幂等key最多60字符 |
| POST /returns | pos.return；consumptionId、quantity、USABLE/UNUSABLE的disposition、businessDate、reason、attachmentId |
| POST /returns/:id/approve | pos.return + inventory.approve；expectedVersion；实际物料审核去向 |
| POST /events/:id/resolve | pos.sync；replacementEventId、reason、attachmentId；同连接同订单且版本不早于异常的ACCEPTED事件 |

## 批次样例（完全合成）

日期应为测试门店当前或过去的实际业务日。网页本地联调工具填写 `events` 数组，连接和游标由页面选择/读取；服务端直接调用使用完整批次：

```json
{
  "sourceBatchId": "synthetic-page-001",
  "expectedCursor": null,
  "nextCursor": "synthetic-page-001-end",
  "events": [{
    "eventId": "synthetic-sale-001-v2",
    "payload": {
      "contract": "scm-pos-v1",
      "externalStoreId": "synthetic-store",
      "orderId": "synthetic-sale-001",
      "sourceVersion": 2,
      "sourceUpdatedAt": "2026-12-09T10:00:00Z",
      "businessDate": "2026-12-09",
      "currency": "USD",
      "status": "COMPLETED",
      "refunds": [{"refundId": "synthetic-refund-001", "lineId": "line-001", "amount": "5"}],
      "lines": [{
        "lineId": "line-001", "menuKey": "demo-dish-standard",
        "quantity": "2", "preparedQuantity": "2",
        "gross": "40", "discount": "4", "refund": "5", "tax": "3", "tip": "2"
      }]
    }
  }]
}
```

金额和数量是非负十进制字符串，最多6位小数，金额另受币种精度限制。行收入=40−4−5=31；税3与小费2只留事实、不再相加或相减。`refund` 是累计商品退款，必须等于该行 `refunds` 明细的合计；无退款时列表可省略或为空。

每个退款ID只能属于同连接同订单同一行。修订退款沿用该ID，更新金额；撤销退款保留ID、金额置0。原始事件保留全部版本；最新退款表是当前投影，不把每次同步累加成新退款。若上游一笔退款涉及多行，adapter须在真实合同确认后按稳定分配行ID映射，不能临时随机生成ID。

`sourceVersion` 是上游可证明单调的订单快照版本，不是系统收到消息时的自增数；晚到的旧消息不能冒充新版本。相同版本仅接受语义一致内容。`sourceUpdatedAt` 必须带时区，不能倒退；`businessDate` 是明确的门店业务日，不由UTC日期猜测。未完成订单status=OPEN；取消也须保留旧行及退款稳定编号。

`preparedQuantity=null` 表示缺真实制作事实，必须阻止扣料和完整毛利；0表示确认未制作。仅退款不能将已制作数量改成0。退款不自动退原料；USABLE退库必须实际物料数量和原耗料分配ID，经审核生效。

`menuKey` 精确对应菜品/规格/套餐/加料组合。成本卡components记录每一制作份数实际耗用的物料基本单位数量及仓库；已包括损耗/出成率的用量不再重复加。跨仓物料逐项校验，一条销售行不能只扣其中一部分后标成功。

## 重试及错误

- 批次编号、内容相同可用原批重试；同编号不同内容409。游标冲突409，须先读当前连接游标，不能盲目倒退。真实分页必须等原始页持久化成功再继续拉下一页。
- 一页最多50事件、每单最多100行/200退款；最外层请求受256KB限制。单事件字段错误保存REJECTED，其他合法事件可接收，整页原文与结果保留。
- ACCEPTED只表示事实已接受；process后需核对各行consumedQuantity与preparedQuantity及error。补货后以新幂等key重试失败处理；相同key用于网络结果未知的重放，不改变body。
- 已经成功的行、新版本中的累计已扣量会保留。BOM冻结后编辑新版本不会改变这些行；未找到成本卡的行补齐映射后首次冻结。
- 旧版本STALE、重复DUPLICATE不产生新扣料；REJECTED/CONFLICT须以正确来源和证据处理，不直接改原始JSON。缺稳定订单ID的坏数据不能随便关联另一订单消除异常。
- 无后台任务；重试由有权限的人员触发。真实上游认证、分页、签名、限流和调度能力仍以 integration-readiness.md 清单为准。
