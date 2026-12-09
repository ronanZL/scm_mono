# P0单据状态与事务设计
日期2026-12-09。主规则引用S17–S20；DP候选仅为具体设计输入。业务动作是否执行、库存是否生效、外部同步状态分别表示，避免一个status混用。

## 两条采购路径
1. 简单：手工采购入库draft→submitted→posted。posted同事务写库存/FIFO层、来源应付、预算使用、审计。审核是否需独立人员按权限/配置；自动模式仍经过同一命令服务。
2. 复杂：采购申请draft→submitted→approved/rejected→关联订单；订单draft→submitted→approved→partially_received/received，未收部分可cancel_remaining。
3. 订单审核同事务快照价格/协议与预算占用；订单行分批收货产生独立收货记录。收货draft/pending_receipt→completed，完成生成并生效采购入库，预算部分转使用、应付形成。
4. 预计量不作为实到量。自动收货必须有被接收的发货数量来源/事件，默认数量=发货量；无接口先人工。失败保留pending/failed和原因，不标completed。
5. 采购退货draft→submitted→completed，原单原退；完成生成负数量入库类记录，同时减少库存与原应付，预算冲减按关联来源。累计退量不得超过可退数量。

## 撤销及重审
- 业务生成库存单不可直接改/反审；来源收货撤销→库存待审、库存与应付反向事件、预算反向轨迹；真实付款保留。
- DP11建议：完整库存可扣回、无后续退货/调拨依赖、不造成不足才允许正常撤销。已耗用复杂关系返回DEPENDENCY_CONFLICT并引导差异调整，不直接reset状态。
- 重新收货增加新的过账修订号，重用单据关联但不复用已撤销流水；同一次重审请求防重。
- 手工库存单也需服务器权限、可逆数量和依赖检查，不是无限制编辑历史。
- 缺票、应付未清不触发会计期间关闭；无需月结/反月结接口。

## 付款与退款
付款是已发生事实的登记：draft→recorded（如配置审核可先submitted）；凭证、日期、币种、来源应付必填。
真实退款为独立RefundRecord；误记冲销为PaymentCorrection，必须关联原记录、原因和凭证，限制累计修正范围。
DP03展示候选：净付款=有效付款（含录入修正）−真实退款；未结清=调整后应付−净付款。负未结清为待退款，不转余额、不抵别单。
示例：原记80实付70，修正−10后有效付款70；不能同时再登记退款10，除非银行确实另退10。
“已记录付款”与“来源应付已结清”分开，不做线上支付执行状态假象。
发票核验缺失只提醒；关联/解除发票不更改采购数量或来源应付。

## 库存/调拨
- 盘点审核后同时生成并生效盘盈/盘亏，不增加二次人工审核。盘盈移动加权；无价按DP07待处理，不自行填0。
- 报损、领用审核时出库；所有出库（含POS）不足拒绝。
- 简单调拨出库审核→发出、生成待审调入；分批收货各自生效，未收仍在途。成本批次保质期继承，无主体间应收应付。
- DP06退回/核销另记关联动作和凭证，不直接修改在途为0；确认前不把这些候选视为全部冻结。
- 晚入库按已确认先盘盈/后盘亏，保留原因和来源，不能实现未经要求的自动消除重复。
- 只调整当前库存金额，零库存普通金额调整拦截候选DP05；不将历史差额摊给未来货。

## POS/预测
外部事件received→normalized→pending_consumption→completed或partial_failed；记录行级成功及失败，重试仅剩余部分。修改/退款需关联版本，旧事件不覆盖新事实。
R03未确认前退款成本路径待定；不得把POS已成交事实因为扣库不足而丢弃。
预测queued→running→ready/incomplete/failed；建议draft→human_confirmed→procurement_draft_created，正式业务审核仍由采购权限执行。
R04未确认前千元结果仅显式开发算例；同建议重复确认只生成一个采购草稿。

## 关键事务示意
authorize → validate version/idempotency → lock relevant balances/budget → validate dependencies/rules → write source revision + movements + payable/budget + audit/outbox → commit → respond。
事务中失败不留下半笔库存/应付；相同operationId不同请求体返回409；超时后客户端查询原operation结果再重试。
