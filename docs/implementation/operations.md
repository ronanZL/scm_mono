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
