# SCM Monorepo

门店供应链一期工程。P0已将原前端Demo迁至apps/web；当前仍为Mock演示，尚无正式API、数据库或真实POS接入。一期业务范围以docs/requirements为准，不以Demo已有页面为准。

## 开发

环境基线：Node.js 22.x、npm 10.x。项目根目录运行：

```powershell
npm ci
npm run dev
npm run check
```

开发地址：http://127.0.0.1:5173，端口严格校验。
根命令转发到 @scm/web；也可运行 npm run dev --workspace @scm/web。
构建产物：apps/web/dist。仓库只维护根package-lock.json。

## 结构

- apps/web：现有React/TypeScript/Vite前端、组件、Mock与测试。
- docs/requirements：[需求入口](docs/requirements/README.md)，已确认与待确认分别维护。
- docs/implementation：[工程规划](docs/implementation/PHASE1_ENGINEERING_PLAN.md)、[P0执行记录](docs/implementation/P0_EXECUTION.md)。
- docs/pre_design：堂食/外卖预测参考材料，未接入生产。
- scripts：研究辅助工具，非日常构建流程。

后端apps/api、worker、共享contracts与预测服务按后续里程碑创建；目前没有占位实现或虚构运行命令。

## Demo与真实业务的区别

[Demo说明](apps/web/README.md)保留演示操作。资金流水、每日摘要等Demo功能不代表纳入一期；现有发票审核驱动采购统计也不能当作一期应付模型。
P0不修改业务行为，不把演示数据迁成真实门店期初，不自动执行银行付款或向供应商发送信息。

## 版本与检查

远端：https://github.com/ronanZL/scm_mono
迁移前基线标签：p0-demo-baseline。使用独立目录检出标签可复现旧结构，避免覆盖当前工作目录。
Git忽略node_modules、dist、.research、.env及日志。不要提交真实凭据；允许的配置模板为.env.example。
构建大包告警列入后续性能工作，不掩盖告警；本阶段检查范围见P0执行记录。
