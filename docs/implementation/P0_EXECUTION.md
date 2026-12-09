# P0执行记录

日期：2026-12-09。结论：P0本地迁移与设计交付已完成；GitHub认证已完成，P0工程提交及迁移前标签已在远端核验；执行记录更新随main继续同步。P1后端实现尚未开始。
业务确认基线仍为S20，R01–R05及未批准DP方案未被此次工程实施自动批准。

## Git关联与版本基线
1. 检查当前目录无Git仓库；git ls-remote检查用户指定远端，无已有分支或提交。
2. 使用现有Git身份配置初始化main，不修改全局身份；origin设为https://github.com/ronanZL/scm_mono.git。
3. 检查.gitignore：排除node_modules、dist、.research、日志和.env，保留.env.example模板。
4. 检查待纳入的166个文件，无超过10MB文件；常见私钥、GitHub/AWS密钥和长凭据模式扫描未发现命中。此扫描不等于全面安全审计。
5. 保存迁移前基线提交f5963df，标签p0-demo-baseline。源代码和需求资料可恢复，忽略的缓存/构建产物不是基线内容。
6. 迁移到npm workspaces，根命令转发@scm/web；保存独立P0迁移提交，再将main及基线标签推送origin并核对远端哈希。不强推。
系统未安装gh CLI；使用已有Git及Credential Manager完成关联，不要求用户提供token，不输出认证信息。

## 文件迁移清单
| 原位置 | 新位置 |
|---|---|
| src/ | apps/web/src/ |
| tests/ | apps/web/tests/ |
| public/ | apps/web/public/ |
| index.html、vite.config.ts、tsconfig.json、eslint.config.js | apps/web/对应文件 |
| 原package.json | apps/web/package.json，包名@scm/web |
| 原README | apps/web/README.md，补充迁移提示和文档链接 |
| package-lock.json | 根目录保留，增加workspace元数据 |
| 根package.json/README | 改为monorepo命令与当前项目入口 |

scripts/extract-kit.mjs仍在根scripts，按脚本位置解析研究缓存、输出到apps/web/src/vendor；仅做语法检查，未执行会覆盖组件的提取动作。
业务代码、测试内容、资源及依赖版本不作功能修改；迁移前标签保留旧Demo全貌。
根dist为迁移前被忽略的旧产物；新构建产物在apps/web/dist，不能将旧dist用作最新部署。

## 技术设计交付
- [架构决策](./architecture.md)：模块化单体、事务/幂等、权限、精度与待确认策略边界。
- [数据模型初稿](./data-model.md)：主要对象、关联、FIFO层/应付/预算/版本及一致性约束。
- [单据状态与事务](./document-flows.md)：两条采购路径、撤销、付款退款、库存、POS和建议。
- [API契约草案](./api-contracts.md)：端点、权限、精确传输、错误、版本与幂等。
- [权限矩阵](./permissions.md)：按范围和能力授权，角色名不写死。
- [验收映射](./acceptance-cases.md)：22组C/Q/R对应业务用例和阶段。
- [POS并行依赖](./integration-readiness.md)：接口资料、真实字段与样例验证清单。

这些是可进入P1的技术设计初稿，不是已实现API/数据库，不宣称后端库兼容已实测。P1创建后端时再验证并锁定版本。

## 已执行验证
环境：Node.js v22.10.0、npm10.9.0、Git2.56.1.windows.1。
迁移前：typecheck通过，lint通过，5个测试文件/60项通过，生产构建通过。
迁移后：根npm run check通过；typecheck、lint、同样60项测试、构建通过。
两次构建均产出index-Bk5l2L5N.css及index-DFfNWJbx.js，业务输出未因目录移动变化。
根锁文件仅workspace元数据改变，依赖版本未升级。
清洁安装npm ci --offline --ignore-scripts成功（325个包）；之后再次运行npm run check全部通过，证明锁文件和缓存可重建当前环境。
逐文件比对90个迁移后的源码、测试、资源及配置，与迁移前Git基线内容一致（换行规范化后）。文档链接检查通过。
研究辅助脚本node --check通过，未执行提取。

浏览器冒烟：
- 根地址进入经营概览壳，发票列表加载18张演示数据。
- 打开INV-DEMO-001详情，原件SVG正常展示、金额500、待审核表单可见。
- 详情路径刷新后再次加载同一记录，路由及资源路径正常。
- 未执行审核/重置，不修改用户的演示业务数据；这不是全页面视觉回归或真实业务验收。

已知非阻断项：
- 生产JS包约1.39MB，Vite大包告警保留；后续按路由拆包，不在P0顺便重构。
- 浏览器记录组件findDOMNode弃用提示，保留后续组件适配任务，不宣称控制台零告警。
- 清洁安装提示当前锁定ESLint版本已停止维护；P0维持基线，后续单独评估升级，不混入迁移。

## 未完成的外部依赖与下一阶段
R01预算金额、R02协议日期、R05税额成本归属仍待产品确认，影响P2金额定稿；R03/R04分别影响P4/P5。
真实POS接口文档/测试凭据/字段样例未提供，清单已准备但未向外部人员发送；不阻断P0/P1。
下一步P1：API/数据库/迁移、认证权限、主数据和真实HTTP契约；不直接跳过基础建设实现完整采购实账。
本地开发服务用于冒烟后已停止；用户可在根目录npm run dev重新启动。

## GitHub推送当前状态

本地P0提交：3b4fd19；迁移前基线：f5963df，标签p0-demo-baseline。
用户已完成本机GitHub登录。核验远端main已包含P0提交3b4fd190e6e8b2db8fc99d02a49298d6ba122729，标签p0-demo-baseline指向f5963dfb0545c7a9fb92b5368aee68a0155b88a7。
此前认证等待已解除；本次将后续执行记录提交一并推送main，并再次核对本地HEAD与远端main一致。未强推、未修改仓库权限或全局Git身份。
