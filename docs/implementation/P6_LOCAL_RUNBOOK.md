# P6 本地核对、演练与异常处理

仅适用于本工程Windows、127.0.0.1:55432/scm_dev或scm_test。不要修改连接串指向生产。所有报告位于Git忽略的 `.local`，不得将备份、口令或完整业务日志附到公开工单。

## 日常只读检查

```powershell
npm run audit:local
npm run monitor:local
```

audit退出0表示当前实现的账、权限、迁移和附件检查均通过，1表示有差异/检查失败；只报告数量或引用ID，不修复。monitor退出0表示本地探针无当前异常，2表示API不可达/非健康、数据库探针失败、POS拒绝或冲突、扣料失败、发货处理失败或库存BLOCKED。有业务异常不代表应立即删除数据；须从对应来源修复。

API响应头 `X-Request-Id` 用于关联500日志。保留请求编号、操作key、来源ID、版本、业务日期、预期/实际数量金额以及脱敏截图。不要记录密码、cookie、CSRF、连接串、附件正文。当前没有外部告警发送，实际生产通知渠道和阈值尚未设置。

## 合成全链路与迁移

API与前端启动后：

```powershell
npm run demo:p5
npm run rehearse:chain
npm run audit:local
npm run rehearse:migrations
```

chain只接受该脚本登记且身份匹配的独立合成商家；每轮使用新fixture，禁止对老板已有业务运行。它会实际写入本地合成单据，但不会调用外部POS或支付。migration只创建随机前缀的一次性库并在结束时删除该库，不重置scm_dev/scm_test。迁移文件原件不修改。

## 离线备份恢复演练

1. 保留本轮合成fixture，以便恢复后用它登录和下载附件；确认当前没有用户编辑或测试运行。
2. 查明3001监听进程，核对命令及工作目录确为本工程API，再停止该进程。不要结束未知进程或另一个PostgreSQL实例。
3. 运行 `npm run rehearse:recovery`。脚本检查没有其他数据库客户端，离线停止专用55432，复制集群及uploads/test-uploads，校验清单，启动55433恢复副本，比较全部表并验证API附件下载，然后关闭副本、重启原55432。**不能与test:api并发运行。**
4. 无论成功或失败，检查报告中的 `originalRestarted`、`cloneStopped`、`restoreVerified`、`dataAuditPassed`。用原方式 `npm run dev:api` 恢复API，再运行audit及monitor；如果原库启动失败，先核对端口、pg_ctl日志和原目录，不将副本覆盖回原目录。
5. 报告/manifest/备份目录保留在 `.local/p6-recovery/<ID>`。恢复过程使用当前已有受控数据库凭据；跨机器密钥保管、逻辑备份、PITR和正式灾备不在本脚本保证范围。
6. 完成验收、退出合成账号后执行 `npm run demo:p5 -- --cleanup`，只清理匹配商家及其凭证文件。备份中的副本仍保留供审查；不开放副本端口，不删除原数据。

源配置必须仍使用项目默认 `.local/uploads` 和 `.local/test-uploads`；更换存储目录、使用外部表空间或其他PostgreSQL大版本时，不直接套用本演练。停止服务期间不接受业务写入；未实现在线跨文件一致性备份。

## 异常处理

| 现象 | 处理顺序 | 禁止做法 |
| --- | --- | --- |
| 超时/响应丢失 | 先查来源状态，原请求与原幂等key重试；同key内容冲突需人工核对 | 换key重复审核、直接补库存 |
| 库存不足或BOM缺失 | 查看失败销售行及已冻结来源，按实际补货/来源更正后重试；成功行不重扣 | 直接把失败标成功、按零成本展示毛利 |
| SOURCE_CHANGED | 重算建议并重新核对快照后确认 | 修改hash或跳过人工确认 |
| 期初审核拒绝 | 核对数量金额、业务/财务确认及凭证；已存在库存历史不能再次期初 | 导入历史应付或删除流水后重录 |
| 附件缺失/哈希不符 | 保留ID与备份证据，从已验证备份恢复到隔离环境核对 | 只改数据库hash“修复”、覆盖未知文件 |
| 迁移checksum不同 | 停止升级并比对文件版本，另做修复迁移设计 | 编辑已应用migration或reset |
| 账与流水不符 | 停止该来源后续过账，导出受控诊断，定位来源/逆向操作 | 直接UPDATE余额凑平 |
| 权限撤销后仍有会话 | 服务端每次重新检查授权；验证403并核对Grant及角色版本 | 只隐藏按钮或给予全店权限绕过 |

## 本地可复核命令

```powershell
npm run typecheck
npm run lint
npm test
npm run test:api
node --test scripts/p6-tools.test.mjs
npm run build --workspace @scm/web
```

API测试仅scm_test，包含真实数据库事务与独立子进程终止；运维工具测试只写临时合成文件并删除。构建输出不是部署。恢复耗时是当次观测，业务RPO/RTO和正式告警阈值必须另行确定。
