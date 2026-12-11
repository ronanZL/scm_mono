# P1本地运行与配置

## 启动、停止和凭据

完整命令见根README。API端口3001，前端5173，专用数据库55432；均只监听本机。
.local/database.json保存随机开发数据库口令，.local/bootstrap.json保存首次管理账号，apps/api/.env保存连接串。全部Git忽略，不复制到工单、聊天或日志。Windows文件权限由工作区继承，Unix mode不能替代Windows ACL；不要将工作区共享给不可信用户。
首次账号是owner@scm.local。查看本地凭据文件后登录并修改密码；文件中的旧密码随之失效。
重启先db:local，再API和web；不删除.local/postgres，不将scm_test指向开发或真实业务库。
启动器不覆盖已有.env，改密/迁移后需同步自己的连接配置。端口占用时先查明占用进程，不终止未知服务。

## 开发数据库与迁移

PostgreSQL17.6通过embedded-postgres包装包17.6.0-beta.15安装；后者版本带beta，仅本地开发使用。生产需托管/正式运维PostgreSQL。
使用migrate deploy执行已审查的SQL；不使用db push。追加迁移而非修改已执行迁移。
测试库迁移命令npm run test:prepare --workspace @scm/api，随后npm run test:api。
测试程序双重检查库名scm_test和ALLOW_INTEGRATION_TESTS，不读取真实商家数据。
如Node PATH仍是22.10，可在当前PowerShell执行：
```powershell
$env:Path = 'D:\develop\nvm\v24.9.0;' + $env:Path
```
这只改变当前终端。Node兼容依据：[Prisma6升级要求](https://docs.prisma.io/docs/guides/upgrade-prisma-orm/v6)。

## 部署边界

NODE_ENV=production要求HTTPS APP_ORIGIN和SESSION_SECURE=true；反向代理提供同源/api。不要开放开发Vite或本地数据库到公网。
健康检查GET /api/v1/health只检查连库。服务端500日志记录错误类型、Prisma错误代码及请求编号，不记录密码、请求正文或连接串。
生产前还需HTTPS/代理、备份恢复演练、对象存储、凭证扫描、账号恢复、日志监控、依赖告警处理和容量验证。本文件不编造SLA。
备份应包含数据库和STORAGE_DIR文件以及关联一致性；P1未提供自动恢复/备份承诺。


## P2补充

P2已加入直接采购、库存来源、应付、资金记录和发票关联；使用及边界见[P2执行记录](./P2_EXECUTION.md)。迁移前先停止API释放Prisma DLL，生成客户端并migrate deploy；保留原数据，禁止reset/db push。升级本地初始老板权限可运行npm run upgrade:local-p2 --workspace @scm/api；它只允许项目本地开发库及初始商家角色，其他角色必须由授权管理员配置。采购税额成本归属和舍入方式必须明确选择，不能将演示税务政策当作财务确认。

## P3 补充

迁移004将既有P2采购层和库存事件接入统一库存表，并新增订单预算与在途库存；不要重复手工导入旧库存。迁移前停止API并备份；本地初始角色使用 `npm run upgrade:local-p3 --workspace @scm/api`，其他角色由管理员授权。实际发货错误记录从采购页面重试，先核对来源编号和数量，禁止直接改数据库状态。无价盘盈、零库存金额差异在库存页面保留处理凭据；处理意见不会自动改变库存。完整边界见[P3执行记录](./P3_EXECUTION.md)。

## P4 补充

迁移005/006新增POS事实、版本、退款来源、BOM及原耗料关联。服务启动后健康检查phase=P4但realPosIntegrationVerified=false；不得只凭phase标记宣称真实接入完成。原始批次游标只代表落库进度，失败扣料从POS页面按当前版本补扣，成功行不重扣。字段/版本冲突须保留原事件并关联正确来源及凭据。无价、缺BOM和缺制作事实不以0成本掩盖。接口认证与定时任务尚未配置，无生产密钥，详见[P4执行记录](./P4_EXECUTION.md)。
## P5 本地运行补充（2026-12-10）

在项目 `.local/p5-venv` 安装 `scripts/requirements-p5.txt` 的锁定时区依赖，API 固定调用仓库堂食/外卖预测脚本；可通过服务端 `PYTHON_BIN` 指定已准备的 Python。预测子进程有超时和输出上限，失败不生成零值。不要把任意脚本路径或命令暴露为请求参数。

停止 API 后执行追加迁移007和本地 `upgrade:local-p5`，保留数据库；预测和建议只接受合成模式，NODE_ENV=production 禁止本阶段写入与助手。迁移/验证命令、独立商家清理和未验收项见 [P5_EXECUTION.md](./P5_EXECUTION.md)。P5 未替代 P6 的恢复演练或生产准备。

## P6 本地核对与恢复（2026-12-10）

已补充 `audit:local`、`monitor:local`、`rehearse:chain`、`rehearse:migrations`、`rehearse:recovery`。完整步骤和异常处理见 [P6_LOCAL_RUNBOOK.md](./P6_LOCAL_RUNBOOK.md)，结果与阻断门槛见 [P6_EXECUTION.md](./P6_EXECUTION.md)。恢复演练会暂停项目专用数据库，必须先停API及测试；只恢复到独立目录55433，原数据目录不覆盖。恢复后启动原API并复核探针。

当前健康phase=P6_LOCAL，realPosIntegrationVerified、thousandModelEnabled、externalAIValidated、productionReady均false。健康只代表当前连库，不代表阶段业务验收或生产放行。恢复副本与报告包含受控本地数据，保持Git忽略，不外发；本轮没有配置外部告警或生产定时任务。
