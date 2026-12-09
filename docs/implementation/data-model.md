# P0数据模型初稿

> P1更新：以下保留P0设计草案与后续业务目标。当前已实现内容、差异及验证以[P1执行记录](./P1_EXECUTION.md)、[实际接口](./p1-api.md)为准；不得把后续采购接口视为已实现。

日期2026-12-09；字段设计不等于数据库已经实现。确认来源见C编号；所有金额策略受R01–R05确认门槛约束。

## 共同字段
id、tenantId、storeId（全商家资料可为空并另有适用门店表）、version、createdAt、createdBy、updatedAt。
单据另有documentNo、businessDate、storeTimeZone、status、currency、sourceType/sourceId、ruleVersion、approvedAt/by、reversalOf、reason。
单据行有lineId、itemId、stockUnitId、purchaseUnitId、conversionSnapshot、quantity、priceBasisQuantity/Amount（保留3斤10元）、unitPrice、netAmount/taxAmount/grossAmount、roundingSnapshot、agreementVersionId及价格快照。
数量与金额不混用一个number字段；禁止跨币种直接相加。门店核算币种统一，多币种采购/汇率未列为一期承诺。

## 实体与关系
| 领域 | 表/聚合建议 | 关键关系和约束 |
|---|---|---|
| 身份组织 | Tenant, Store, Warehouse, User, Role, Membership, RoleCapability, StoreGrant | Warehouse归属Store；组织内多店授权；业务行归属服务端验证 |
| 物料 | Item, ItemCategory, Unit, ItemUnitConversionVersion | 换算正数、有生效版本；旧单保留快照 |
| 供应商 | Supplier, StoreSupplier, SupplierItemScope, AgreementPriceVersion | 供方物料门店+有效期；重叠拒绝任意择价；R02待确认 |
| 预算 | PurchaseBudget, BudgetReservation, BudgetMovement | 门店/月/币种；reserved与used独立；跨月引用原预算；R01影响基数 |
| 采购 | PurchaseRequest/Line, PurchaseOrder/Line, Receipt/Line, PurchaseReturn/Line | 申请到订单行有来源映射；收货对应订单行与数量；退货对应原收货/手工入库行 |
| 库存单 | InventoryDocument/Line | 类型含采购入库、采购退货负入库、盘盈、盘亏、领用、报损、移库/调拨；manual/business来源区分 |
| 库存账 | InventoryMovement, StockBalance, CostLayer, CostAllocation | 仓库物料余额；按生效入库顺序FIFO；出库行对应多个成本层分配；来源不重复记账 |
| 批次与期初 | Lot, OpeningBalance, CountSession/Line | 内部成本层可追溯，不能伪造成实际生产批次；期初qty+amount，盘点qty-only |
| 调拨 | Transfer/Line, TransferShipment, TransferReceipt, TransitAdjustment | 发出、在途、累计收货/退回/核销各自累计；入库继承批次保质期成本，不产生主体间应收应付 |
| 应付 | PayableSource, PayableAdjustment | 一笔采购来源与其应付唯一对应；已付不改变原应付；退货/来源撤销通过调整流水变化 |
| 付款记录 | PaymentRecord, RefundRecord, PaymentCorrection, VoucherAttachment | 建议DP01一笔来源应付多笔付款；真实退款与误记冲销不同类型，修正不能双减；不跨单抵扣 |
| 发票 | Invoice, InvoiceLine, InvoiceBusinessLink | 发票与业务单据多对多；关联金额及币种显式存储，上传不形成采购应付 |
| BOM/POS | BomVersion/Line, PosConnection, PosEvent, PosOrderVersion, MaterialConsumption, ConsumptionAttempt | 外部ID+版本防重；原始事实与规范化数据分开；扣料应用BOM/单位/仓库快照；R03 |
| 预测 | ForecastRun, ForecastInputSnapshot, Recommendation/Line, RecommendationSource | 渠道/指标/模型/版本/时间范围可追溯；三模型独立选用，不相加；R04 |
| 审计任务 | AuditEvent, IdempotencyRecord, Job, OutboxEvent | 请求哈希与结果、主体/动作、关联ID、错误及重试次数；敏感凭据不入审计 |

## 数量与金额一致性
- 同一sourceType/sourceId/lineId/postingRevision的同类生效事件唯一；撤销记录引用原事件，不重复撤销。
- 每个FIFO分配的出库数量合计等于出库行数量，成本分配之和等于出库成本；余额不足整笔拒绝，POS失败另存待处理。
- 在途=已发出−已收−已退回−已核销，不能直接将差额改为已收货。
- 所有来源外键校验tenant一致；跨门店只允许明确调拨等业务，禁止通过传入storeId绕权限。
- 预算剩余额度=预算−有效占用−实际使用，退撤引用原池；订单转实际不重复计。
- 应付、净付款与未结清分别存来源/流水、汇总可重建。DP03候选汇总公式在文档状态中标示，不把待批展示方案宣称已批准。
- 购入成本总额与税额成本归属待R05；不得把运费分摊基数未税推定为库存未税。
- 普通日期补录不得自动将新的库存成本层插入历史并重算旧出库。业务日期与实际过账顺序分离；FIFO按实际入库生效顺序，补录历史影响按差异调整边界设计。
- 历史未结业务不做默认迁移；期初由业务/财务核对，确认留痕DP10具体化后评审。

## P1需落实而非新产品问卷
字段长度/索引、税率精度、单据编号并发、保质期未知显示与预警、复合外键、数据库权限、迁移脚本与回滚演练。
正常撤销、盘盈无价、在途差异等DP候选用状态/算例评审后实施。
