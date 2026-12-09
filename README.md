# SCM Monorepo

门店供应链一期工程。P1已接入真实PostgreSQL与API，可维护主数据、门店权限和凭证；采购过账、库存流水及付款闭环在P2/P3实现。
需求以[已确认基线](docs/requirements/CONFIRMED.md)为准，[R01–R05](docs/requirements/PHASE1_RULE_PROPOSALS.md)仍待确认。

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
