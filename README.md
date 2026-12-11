# SCM Monorepo

门店供应链一期工程。P3已加入申请、订单、分批收货、预算占用转换，以及期初、盘点、领用、报损、移库和跨店在途调拨；保留P1主数据和P2采购结算。实现范围与限制见[P3执行记录](docs/implementation/P3_EXECUTION.md)。
需求以[已确认基线](docs/requirements/CONFIRMED.md)为准，[规则清单](docs/requirements/PHASE1_RULE_PROPOSALS.md)中R01/R02/R03/R05已确认，仅R04待确认。

## 本地启动

使用Node.js >=22.12、<25（本轮验证24.9.0）与npm10/11。不要将凭据发到聊天或提交Git。

```powershell
npm ci
npm run db:generate
npm run db:local
```

最后一个命令持续运行项目专用PostgreSQL17.6，仅监听127.0.0.1:55432。首次运行创建scm_dev、scm_test及忽略的apps/api/.env、.env.test；已有配置不覆盖。保留该终端，另开终端：

```powershell
npm run db:migrate
npm run bootstrap
npm run dev:api
```

bootstrap只在空商家库初始化，随机管理密码写入本地[.local/bootstrap.json](.local/bootstrap.json)。登录后可修改密码；修改会撤销全部现有会话。再次执行不会重置已有账号或数据。
第三个终端：

```powershell
npm run dev
```

访问http://127.0.0.1:5173。开发代理将/api转到3001。API开发命令先编译再运行，修改后需重启。Windows重新生成Prisma客户端或更新依赖前先停API/web，避免已加载DLL被占用。Ctrl+C停止各服务；数据库目录.local/postgres持久保留。

外部独立PostgreSQL也可使用：按apps/api/.env.example配置，不运行db:local。开发实例和嵌入式包装库仅用于本地，不作为生产部署方案。

## 验证

```powershell
npm run check
npm run test:prepare --workspace @scm/api
npm run test:api
npm run build:demo
```

check包含生成客户端、类型、Lint、60项原前端测试及前后端构建。API测试另需scm_test和ALLOW_INTEGRATION_TESTS=true；测试只清理本次唯一夹具，不重置数据库。
[交付、验证与限制](docs/implementation/P1_EXECUTION.md)；[运行说明](docs/implementation/operations.md)。

## 工程目录

- apps/web：默认真实API工作台；原Demo通过npm run dev:demo显式启动，单独build:demo。
- apps/api：NestJS服务、Prisma模型/SQL迁移及真实数据库集成测试。
- packages/contracts：前端公共数据类型；服务端仍独立授权和校验。
- docs/requirements：已确认、待确认及来源。
- docs/implementation：[工程路线](docs/implementation/PHASE1_ENGINEERING_PLAN.md)、设计与执行记录。
- docs/pre_design：预测参考材料，尚未接入业务。
- scripts/local-postgres.mjs：专用本地数据库启动器。

正式build不包含Demo入口、Mock与重置按钮。vite preview仅供静态预览，没有API代理；部署必须配置同源/api反向代理。
仓库：https://github.com/ronanZL/scm_mono；历史基线标签p0-demo-baseline。

## P2使用与已有本地环境升级

停止API后生成客户端、执行追加迁移，再启动API。数据库和业务数据不重置。

```powershell
npm run db:generate
npm run db:migrate
npm run upgrade:local-p2 --workspace @scm/api
npm run dev:api
```

upgrade:local-p2只允许127.0.0.1:55432/scm_dev，并只补齐本地bootstrap老板角色的新能力；不会为客户自定义角色自动授权。其他用户通过授权管理员分配采购查看/录入/审核、历史补录、金额配置及付款登记能力。

登录后选择“采购入库与结算”，先明确采购配置中的税额成本归属与舍入方式，再维护仓库、单位、分类、物品、供应商、供货范围和业务日期有效的未税协议价。凭证先在“门店凭证”上传。草稿保存后核对金额，再审核入库；金额均由服务端计算。

详见[P2执行记录与实现边界](docs/implementation/P2_EXECUTION.md)。旧Demo仍用npm run dev:demo，与真实数据独立。

## P3 本地升级与入口

停止 API 后执行 `npm run db:generate`、`npm run db:migrate`、`npm run upgrade:local-p3 --workspace @scm/api`，再启动 API。追加迁移保留 P2 数据；权限升级仅限本地初始老板角色。重新登录后使用“采购申请与订单”和“库存与调拨”，采购税额政策仍须明确配置。

P3 不含 POS 实际接口和预测，复杂来源更正及试用边界见[P3执行记录](docs/implementation/P3_EXECUTION.md)。

## P4 本地POS接入与成本验证

P4新增“POS销售与成本毛利”：内部规范事件落库、版本/退款防重、BOM仓库映射、FIFO扣料与失败补扣、实际物料退库和完整性毛利。**真实POS接口、权限及脱敏样例尚缺，真实联调未验收。**

停止API后依次执行 `npm run db:generate`、`npm run db:migrate`、`npm run upgrade:local-p4 --workspace @scm/api`，再启动API。合成验收可运行 `npm run demo:p4`，凭据见本地 `.local/p4-demo.json`，演示完退出账号后运行 `npm run demo:p4 -- --cleanup` 清理独立合成商家。严禁把这些样例当真实销售。

详见[P4执行与验收缺口](docs/implementation/P4_EXECUTION.md)、[内部事件契约](docs/implementation/POS_LOCAL_CONTRACT.md)。

## P5 可独立的本地预测与采购建议

新增“预测与采购建议（本地）”，封装原堂食/外卖基线，支持 BOM 原料需求、销量法、独立安全库存法、来源快照和人工确认申请草稿。R04 未确认，千元用量禁用；助手仅为受控本地规则入口，未接外部 LLM。**P5 整阶段尚未验收，不使用合成样例替代真实 POS 验收。**

准备项目 Python venv 并安装 `scripts/requirements-p5.txt`，停止 API 后生成客户端、追加迁移及执行 `npm run upgrade:local-p5 --workspace @scm/api`，再恢复服务。`npm run demo:p5` 可生成独立合成演示商家；退出后 `npm run demo:p5 -- --cleanup` 清理。完整步骤、测试及边界见 [P5执行记录](docs/implementation/P5_EXECUTION.md)。

## P6 可独立的本地验收准备

已验证合成跨阶段链路、进程中断与响应丢失重试、部分退货迁移、独立端口数据库与凭证恢复。`npm run audit:local` 只读核对账、权限和文件；`npm run monitor:local` 检查服务及待处理异常。演练步骤见 [P6本地操作手册](docs/implementation/P6_LOCAL_RUNBOOK.md)，测试和缺口见 [P6执行记录](docs/implementation/P6_EXECUTION.md)。

恢复演练需要停本地API及测试，不可与回归并发；不覆盖原库。**真实POS、R04、外部AI仍待办，P6未整阶段验收、未部署生产、未放行真实门店试用。**
