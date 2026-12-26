# aisz 私人收件部署

本分支仅通过 GitHub Actions 的 Deploy Backend 手动部署 main，不启用 Upstream Sync。
网页和 API 使用 mail.aisz.mom，收件地址使用 in.aisz.mom。
非敏感配置使用仓库内的 `deploy/aisz.wrangler.toml`。`MAIL_RUNTIME_SECRETS` GitHub Secret
保存 JWT_SECRET、PASSWORDS 和 ADMIN_PASSWORDS；部署时以 Worker 加密 Secret 绑定上传，
不再使用 BACKEND_TOML，也不提供输出凭据的调试模式。迁移存储方式不轮换密码或 JWT。

部署前备份 D1。首次部署创建空库表结构；部署脚本核对全部表和索引定义后，才补写缺失的
`db_version` 标记。结构不完整或已有版本不一致时停止部署，不能用改版本号代替迁移。
已有旧版本数据库须按上游迁移文档处理。依赖按锁文件安装，部署后自动检查权限和收件查询。
禁用发信通道、OAuth、公开注册、访客创建邮箱、自动回复、AI 和定时清理。
管理员创建固定收件地址，源邮箱保留原件。邮件 API 使用地址 JWT 和站点密码，不共享管理员凭据。

通过 /api/parsed_mails 获取正文，在调用端按账号、服务和本次验证码请求时间筛选。
须分别验证未授权拒绝、邮箱隔离、真实转发和重复/过期验证码，不能将数据库测试数据视为真实投递测试。

## 运维检查

- 数据库容量面板设置为 `free` 仅控制容量显示，不修改 CF 账单或套餐。
- 定时清理、邮箱到期及公开注册保持关闭。收到未知地址的邮件会拒收。
- 数据库写入失败或未返回有效邮件 ID 时，收件入口明确拒收并停止转发、通知等后续操作，避免静默接受未保存邮件；这不是自动重试承诺。
- 使用 `deploy/prepare-secrets.ps1` 上传本机已有凭据，Secret 中 PASSWORDS 和 ADMIN_PASSWORDS 是 JSON 数组字符串。不要重新生成凭据来修复显示问题。
- 测试命令：`node --test scripts/aisz-deploy.test.mjs scripts/private-inbox.test.mjs scripts/read-verification-code.test.mjs scripts/code-api.test.mjs scripts/receive-email-entry.test.mjs e2e/unit/tests/receive-storage.test.mjs`，另运行 `pnpm --dir worker typecheck`、Worker lint、前端测试与构建。Miniflare 使用本地邮件事件和临时 D1，不会向真实邮箱投递。
- `scripts/aisz-health.mjs` 从环境变量 MAIL_RUNTIME_SECRETS 读取凭据，仅输出版本、数量和检查状态，不输出邮件内容或密钥。
- 本次检查的数据库快照保存在仓库旁 `.private/mail-audit-20261202/part-*.dpapi`。每段采用当前 Windows 用户 DPAPI 加密；按文件名顺序解密并拼接得到含 schema/data 的 JSON。它是本机备份，不是异地灾备；没有启用定时备份。
- 目前使用 D1 存放邮件，不是无限附件归档。大邮件可能触及数据库单行大小限制；需要完整的大附件归档时应另行设计对象存储，不要直接开启删除附件选项。
- Gmail 垃圾邮件不保证转发；多收件人、密送和多次转发可能使来源分类显示未知。备注标注不是身份认证。

## 转发账号与统一收件箱

多个原邮箱统一转发到 `inbox@in.aisz.mom`，保留原邮件，不需要每个账号一个接收地址。
来源账号自动识别，不需要再次登记；原邮箱的转发仍须在 QQ、Gmail 等服务商处启用。打开已识别邮件的详情，点击“修改备注”即可选填昵称；留空仅显示邮箱，备注与邮箱相同时也只显示一次。

本部署模板打开 `ENABLE_PRIVATE_INBOX`、`ENABLE_INBOX_ON_RECEIVE` 和 `ENABLE_MAIL_READ_STATUS`。先备份 D1，再手动部署。脚本在核对主库后应用 `db/aisz-inbox.sql`，补建缺失的表和索引，不重建主库。`/admin` 的[私有统一收件箱](./feature/private-inbox.md)支持跨页搜索已整理的摘要；`/admin?view=classic` 保留原来的当前页筛选。部署后先核对原件数量与转发配置，再打开后台检查整理进度。部署健康检查不会代为生成摘要，也不替代真实外部转发测试。

模板保留 `ENABLE_MAIL_GZIP=false`，不重压历史邮件、不启用自动清理。容量显示以管理员选择的上限为准，不调整实际计费。邮件系统及取码 Worker 使用两个独立的手动工作流。

`GET /admin/forwarding_accounts` 返回已有备注项；`POST /admin/forwarding_accounts` 接收 `{address, source, label}`，label 可省略或为空字符串，清空备注不会关闭转发或影响识别。管理员只能为已存在的接收地址保存。备注保存在 D1 settings，无需迁移；已有配置保留，账号资料不写入公开源码。未识别邮件只显示“未知”，不提供手动指定来源来覆盖证据的入口。
管理邮件接口和 `/api/parsed_mails`、`/api/parsed_mail/:id` 返回 `account_label`、`forwarding_account`、`account_status`、`account_method`。状态为 identified、unknown 或 ambiguous；后两种显示“未知”，账号字段为 null。邮箱 JWT 仍限制接收邮箱访问，但共用同一接收邮箱的原账号不构成独立安全隔离。
QQ 优先提取信封发件地址中的数字账号，并核对目标和 X-QQ-AUTO-FWD，不依赖备注表。其次识别目标匹配的 X-Forwarded-For / X-Forwarded-To 来源目标对（包括已实测 Gmail），多跳或相互冲突的信息不猜测。其他邮件优先使用唯一的 Delivered-To / X-Original-To 原投递地址，再回退到唯一的 To / Cc 原收件人；直接发往统一地址的邮件不会归到其他抄送人。From、显示名称、正文和备注表不用于选择来源。历史邮件在读取时识别，不改写原邮件。
此功能仅作归类，不是身份认证；邮件头可伪造，不能用于授权。其他服务商须分别实测，密送、列表和多次转发可能未知或推断不准确。
验证码查询增加 `-Account 原邮箱地址`（Node CLI 为 `--account`），只选择已识别且来源相符的邮件，再结合原有发件人、主题、时间筛选。
回归测试：`pnpm --dir frontend test src/utils/__tests__/forwarding-account.test.js src/components/__tests__/mail-account.test.js`，覆盖无登记识别、歧义、选填备注、重复显示和编辑失败；手动部署也运行这些检查。上线后检查桌面、移动端邮件详情和备注操作，并核对现有邮件、备注与转发规则未变。

## 统一入口

`https://hub.aisz.mom` 为独立静态入口，源码在 `portal/`，Worker 名称为 `aisz-hub`。邮件中心链接到 `https://mail.aisz.mom/admin`，密码库链接到 `https://vault.aisz.mom/#/vault`。两者在新标签页打开并独立登录。
入口不提供单点登录或同屏读取，不存储凭据，不绑定数据库，不加载脚本、第三方字体或分析服务。CSP 禁止脚本、连接和嵌入；链接不传递 referrer 或 opener。入口无需登录，因为只有导航信息；邮件和密码库的访问保护保持不变。
`Deploy Aisz Hub` 只支持手动触发，使用已有 CF 部署 Secret，仅部署入口，不触发邮件或密码库部署。检查命令为 `node --test portal/portal.test.mjs`，本地预览使用 `wrangler dev --config portal/wrangler.toml`。

## 独立密码库

`Deploy Aisz Vault` 为仅手动触发的独立流程，检出固定版本的 `yiying6964/warden-worker`，部署到 `vault.aisz.mom` 和独立数据库 `aisz-vault`。
它复用本仓库现有 CF 部署权限，使用独立的 `VAULT_D1_DATABASE_ID`、`VAULT_JWT_SECRET`、`VAULT_JWT_REFRESH_SECRET`、`VAULT_ALLOWED_EMAILS` Secrets，不触发邮局部署。
每次部署默认关闭注册，开户时短暂开启，完成后关闭。主密码不存入 GitHub。密码库的备份与限制见源码仓库 `docs/aisz-deployment.md`。

## 本机凭据与验证码

其他软件可调用独立的 [限定邮箱取码 API](./feature/code-api.md)：`https://codes.aisz.mom/v1/code`。
它使用单独的邮箱限定 Token，不需要站点密码或统一收件箱 JWT。旧查询脚本和收件服务保持可用。

密码库更改登录邮箱使用管理员限时授权，不启用发件服务。独立 Worker 的
`EMAIL_CHANGE_GRANT` Secret 限定用户、旧/新邮箱、当前安全戳、有效期和一次性授权码哈希。
网页使用现有主密码重新封装密码库密钥，后端原子更新邮箱及认证信息，不改动条目密文。
部署会修正界面提示，明确授权码由管理员提供而非邮件发送。完成后删除授权，验证新邮箱登录、
原有条目解密和条目数量；注册继续关闭。详细操作见密码库源码 `docs/aisz-deployment.md`。

Windows 凭据以当前用户 DPAPI 加密保存在仓库旁的 `.private` 目录。勿提交此目录。
需要网页登录时，本机运行 `deploy/show-access.ps1` 查看密码；不要把输出粘贴到聊天或日志。
运行 `deploy/read-code.ps1 -Sender 'noreply@example.com' -Subject 'verification' -Since '2026-11-30T08:00:00Z'` 查询本次请求后的验证码。
默认查询 inbox@in.aisz.mom。接口返回 `found`、`not_found`、`ambiguous` 或 `scan_limit`；找不到时不会猜测。
默认 `-Format auto` 支持纯数字、紧邻中英文验证码提示的字母数字混合码，以及已观察到的十位大写字母模板。保留大小写与前导零，多个不同候选仍返回 ambiguous。优先读取纯文本，只有 HTML 正文时进行不执行脚本、不加载图片和链接的文本提取。普通单词、无提示的混合/字母订单号、URL 和邮件地址不作为相应验证码。
省略 `-Digits` 时，有明确提示的代码自动识别 4 至 12 位，分格的单个数字（空格、换行或 HTML 单元格）只在提示后合并；无提示的纯数字仍沿用六位兜底。显式 `-Digits 6` 则严格限制六位，不会截取更长代码的一部分。`-Digits` 的范围扩展为 4 至 12，混合码按字符数计算。`-Format numeric` 限定纯数字，`-Format mixed` 限定同时含字母和数字；其他纯字母格式须显式用 `-Format letters -Digits 长度`。Node CLI 对应 `--format` / `--digits`，模块调用对应 `format` / `digits`。
原命令无需改动，账号、发件人、主题、时间筛选保持有效。不猜测无提示的分格数字或多段数字组，不支持带连字符的分组验证码。它不是所有服务的通用解析器，不验证发件人身份，也不自动登录。
样本核查只读取 QQ 搜索摘要和已读邮件正文，不改变未读状态；回归覆盖分格数字、十位字母、双语登录码、安全代码、2FA 主题、临时注册与混合码等模板。测试中的验证码、地址及无关身份信息均已替换，不把原邮件或有效凭据提交到仓库。
提取规则在 `shared/verification-code.mjs` 中由本机脚本和专用取码 Worker 复用。修改本机脚本立即生效；云端规则更新须手动部署 Deploy Aisz Code API，不会自动部署邮局或改变转发配置。
仅在等待验证码期间每隔 3 至 10 秒调用，并设置总超时；不要持续高频轮询。
使用其他机器时设置 MAIL_API_BASE、MAIL_ADDRESS_JWT、MAIL_SITE_PASSWORD 后运行 `scripts/read-verification-code.mjs`。
测试命令：`node --test scripts/read-verification-code.test.mjs`。
