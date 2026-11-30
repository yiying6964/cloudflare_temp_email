# aisz 私人收件部署

本分支仅通过 GitHub Actions 的 Deploy Backend 手动部署 main，不启用 Upstream Sync。
网页和 API 使用 mail.aisz.mom，收件地址使用 in.aisz.mom。
配置通过 BACKEND_TOML Secret 提供；凭据不得提交到仓库，禁止开启 DEBUG_MODE。

部署前备份 D1。首次部署执行 db/schema.sql 的幂等建表语句；已有旧版本数据库须按上游迁移文档处理。
禁用发信通道、OAuth、公开注册、访客创建邮箱、自动回复、AI 和定时清理。
管理员创建固定收件地址，源邮箱保留原件。邮件 API 使用地址 JWT 和站点密码，不共享管理员凭据。

通过 /api/parsed_mails 获取正文，在调用端按账号、服务和本次验证码请求时间筛选。
须分别验证未授权拒绝、邮箱隔离、真实转发和重复/过期验证码，不能将数据库测试数据视为真实投递测试。
