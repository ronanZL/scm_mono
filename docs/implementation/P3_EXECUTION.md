# P3 执行记录

日期：2026-12-09。本阶段在 P1/P2 上扩展申请、订单、收货和仓库库存。采用已确认的 R01/R02/R03/R05；R04 留待预测阶段。

## 已实现

- 采购流程按门店配置：直接采购、必须订单、必须申请；申请审核后建订单，订单审核重新核价并冻结快照。前端新增“采购申请与订单”。
- 订单审核占预算，分批收货同时释放对应占用、增加实际使用；原订单预算月份保留，实际收货日期另存。余量取消只释放剩余占用，已收货应付及付款保留。原单退货沿用 P2 来源快照。
- 运费按实际收货分类录入，释放对应预留运费；实际超出预留时重新检查预算。10 件商品每件 10、计划运费 5，收 6 且实际运费 5 时，实际使用 65、剩余占用 40，取消余 4 后占用为零。
- 实际发货记录以来源编号及内容去重；配置自动收货时按该发货数量触发共同收货事务。失败保留异常、允许重试或凭据取消；未处理发货阻止取消订单。预计数量不会生成收货。
- 统一库存层接入 P2 来源，通过追加迁移保留旧数据。期初、盘点、领用、报损、移库、跨店调拨、当前金额调整均有来源单、版本、权限、凭据及流水。前端新增“库存与调拨”。
- 出库按仓库 FIFO，库存不足整笔拒绝；来源消耗同步 P2 剩余数量，防止已消耗采购再次全额退回。移库与调拨继承成本、来源、批次、保质期和入库顺序。
- 盘点审核直接产生盈亏流水，盘盈按当时仓库移动加权成本，无二次审核。保存后库存变动需重新盘点；无价盘盈保存为待处理差异。
- 跨店调拨按门店 ID 排序加锁，同时校验两店能力与物品基本单位；发出后在途独立计量，支持分批收、退回、核销，末次金额结清尾差，不生成主体间应收应付。
- 简单来源反审仅在没有后续依赖时逆向留痕；不删除旧事件或重算历史出库。当前库存金额可凭据调整，负金额不能使库存价值为负；零库存差额保留独立差异，不能摊入未来新货。
- 晚入库更正沿用先盘盈、补来源、再盘亏的人工路径；盘点/金额调整可关联采购编号、原因及凭据，不自动抵消历史差异。

## 数据与接口

迁移 `202612090004_p3_procurement_inventory` 增加 ProcurementConfig、ProcurementRequest、ProcurementOrder/Line、OrderBudgetEvent、ProcurementShipment、InventoryDocument/Layer/Entry、InventoryTransit、TransitEvent；包含租户/门店复合外键及数量金额约束。旧 Purchase 增加 orderId、budgetMonth。

接口均在 `/api/v1/stores/:storeId` 下，沿用 Session、CSRF、Idempotency-Key、expectedVersion：

| 路径 | 用途 |
| --- | --- |
| GET procurement；POST procurement/config | 列表与流程配置 |
| POST procurement/requests；requests/:id/draft、approve | 申请及审核 |
| POST procurement/orders；orders/:id/draft、approve、receive、cancel | 订单、分批收货、取消余量 |
| GET procurement/orders/:id | 订单来源与剩余数量 |
| POST procurement/orders/:id/shipments；shipments/:id/process、cancel | 实际发货、异常重试/取消 |
| GET/POST inventory；GET inventory/:id | 库存列表、新建来源、详情 |
| POST inventory/:id/draft、approve、reverse、resolve | 编辑、审核、依赖反审、差异处理 |
| POST inventory/transit/:id | RECEIVE / RETURN / WRITE_OFF 分批处理 |

新增能力：procurement.manage、inventory.view/edit/approve/backdate；价格、采购、门店授权仍独立检查。详见控制器及 Zod 请求结构，不开放库存层直接增删接口。

## 实现边界

- 一个申请最多建一个订单，允许订单数量小于申请；暂不支持申请拆成多订单或多申请合单。
- 订单收货后的更正使用原采购退货，暂不开放整张收货撤销后自动重开订单余量；已完成调拨收货也不支持随意回改原发出单，应按关联逆向业务处理。
- 跨币种调拨拒绝，未推测汇率。跨店物品须显式对应、基本单位编码相同，未自动推测单位换算。
- 实际发货有人工登记入口及自动收货处理，但尚未接供应商外部接口；没有常驻后台队列，失败须显式重试。
- 期初业务/财务确认采用说明和凭据留痕，未实现两位不同用户会签。P2 税额输入、分类运费和舍入边界继续适用。
- 列表当前最多 100 单据/在途、1000 库存层，尚未提供完整分页检索。P4 POS 和 P5 预测未实施。
- 本阶段为本地可运行交付，复杂历史修复和真实门店试用仍需业务验收，不将自动化通过视为生产上线批准。

## 验证与运行

自动化覆盖申请到订单、收 6 取消 4、跨月与实际运费、冻结价格、分批完结、FIFO、盘点盈亏与无价异常、移库反审、并发防负库存、零库存差额、当前金额调整、调拨发 10 收 8 再收 2、退回/核销、发货重试与幂等、共享预算和两店权限隔离；同时回归 P1/P2。

- `npm run check` 通过：Prisma、类型、Lint、原 Demo 60 项测试、正式构建。
- `npm run test:api` 最终 41 项全部通过（Node 计数包含父测试）；测试在隔离 scm_test 中创建并清理独立商家。
- `npm run build:demo` 通过；正式及 Demo 构建仍有超过 500 kB 的 chunk 提示，尚未拆包。
- 浏览器验证本地既有登录会话刷新后显示 P3，采购订单页、库存调拨页及期初录入表单正常加载；未在现有业务商家录入测试单。本轮浏览器验证仅为页面冒烟，完整业务算例通过 API 集成测试验证。
- scm_test、scm_dev 均已应用迁移004，本地初始老板角色已补齐权限，API 已恢复。未重置原数据，未提交或推送 Git。

升级：停止 API → `npm run db:generate` → `npm run db:migrate` → `npm run upgrade:local-p3 --workspace @scm/api` → `npm run dev:api`。权限脚本仅处理本地 scm_dev 初始商家的初始老板角色，客户角色须由管理员明确授权。数据库不得 reset 或 db push。

本地入口 http://127.0.0.1:5173，API 3001，项目 PostgreSQL 55432。先在“采购入库与结算”明确税额成本及舍入政策，再进入新模块。原 Demo 继续独立运行。
