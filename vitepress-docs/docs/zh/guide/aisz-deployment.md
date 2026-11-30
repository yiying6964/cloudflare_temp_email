# aisz 私人收件部署

本分支仅通过 GitHub Actions 的 Deploy Backend 手动部署 main，不启用 Upstream Sync。
网页和 API 使用 mail.aisz.mom，收件地址使用 in.aisz.mom。
配置通过 BACKEND_TOML Secret 提供；凭据不得提交到仓库，禁止开启 DEBUG_MODE。

部署前备份 D1。首次部署执行 db/schema.sql 的幂等建表语句；已有旧版本数据库须按上游迁移文档处理。
禁用发信通道、OAuth、公开注册、访客创建邮箱、自动回复、AI 和定时清理。
管理员创建固定收件地址，源邮箱保留原件。邮件 API 使用地址 JWT 和站点密码，不共享管理员凭据。

通过 /api/parsed_mails 获取正文，在调用端按账号、服务和本次验证码请求时间筛选。
须分别验证未授权拒绝、邮箱隔离、真实转发和重复/过期验证码，不能将数据库测试数据视为真实投递测试。

## 本机使用

Windows 凭据以当前用户 DPAPI 加密保存在仓库旁的 `.private` 目录。勿提交此目录。
需要网页登录时，本机运行 `deploy/show-access.ps1` 查看密码；不要把输出粘贴到聊天或日志。
运行 `deploy/read-code.ps1 -Sender 'noreply@example.com' -Subject 'verification' -Since '2026-11-30T08:00:00Z'` 查询本次请求后的验证码。
默认查询 inbox@in.aisz.mom。接口返回 `found`、`not_found`、`ambiguous` 或 `scan_limit`；找不到时不会猜测。
脚本只处理纯文本正文与主题中的 4 至 8 位数字（默认 6 位），不提供所有服务的通用解析保证，不验证发件人身份，也不自动登录。
仅在等待验证码期间每隔 3 至 10 秒调用，并设置总超时；不要持续高频轮询。
使用其他机器时设置 MAIL_API_BASE、MAIL_ADDRESS_JWT、MAIL_SITE_PASSWORD 后运行 `scripts/read-verification-code.mjs`。
测试命令：`node --test scripts/read-verification-code.test.mjs`。
