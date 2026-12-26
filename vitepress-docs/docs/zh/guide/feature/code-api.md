# 限定邮箱取码 API

地址：`POST https://codes.aisz.mom/v1/code`。独立 Worker `aisz-code-api` 只查询既有 D1 邮件表，不注册收件入口、不发信、不修改邮件已读状态。它不部署或替换 `aisz-mail`。

每个随机 256 位 Token 只允许一个原邮箱和一个内部接收地址。客户端只提供这个 Token，不需要站点密码、管理员密码或统一收件箱 JWT。云端只保存 Token 的 SHA-256 摘要及范围策略，不保存明文 Token。初次签发有效期为 90 天，可单独撤销或轮换。

## 调用

只传 `account` 即可取最近的验证码。兼容模式同时指定发件人和主题时，正文已有明确验证码的情况下，普通主题中的无提示数字编号不参与兜底匹配。带验证码提示的主题、正文中相互冲突的候选码仍会参与判断。

取码接口直接读取原件，不等待管理页生成摘要。使用检查点时，早于允许时间的有效请求直接返回 `not_found`，查询也会在读取正文前排除创建检查点时已有的 ID。账号、来源标记、时间、站点与冲突校验不变。

只需提供邮箱 `account` 和该邮箱自己的 Bearer Token，默认返回最近 10 分钟内最新一封验证码邮件的验证码。不需要提前知道发件地址或主题。只在自己可信的软件后端配置 Token，不要放在网页公开 JavaScript、URL、截图或日志中。

```bash
curl 'https://codes.aisz.mom/v1/code' \
  -H "Authorization: Bearer $CODE_API_TOKEN" \
  -H 'Content-Type: application/json' \
  --data '{"account":"your-account@qq.com"}'
```

`account` 必须与 Token 绑定邮箱相同。`sender`、`subject`、`since` 全部选填；省略、空字符串或 null 都表示不添加该条件。提供时，`sender` 精确匹配发件邮箱，`subject` 不区分大小写匹配主题关键词。多个网站同时发码时可以加这些条件，接口不会自动知道你正在登录哪一个网站。

旧调用参数仍然支持，结果为满足筛选条件的最新验证码邮件：

```json
{"account":"your-account@qq.com","sender":"noreply@example.com","subject":"验证码","since":"2026-12-03T10:00:00+08:00"}
```

时间仅为格式示例。可在目标网站请求验证码前记录带时区的 ISO 时间作为 `since`，避免返回本次请求前的码；不传就按最近 10 分钟查询。可选 `max_age_seconds` 默认为 600，允许 30 至 1800；显式 `since` 不能早于当前时间 30 分钟。实际查询从两者中更近的时间开始。只按收件时间过滤，无法判断第三方验证码是否已使用、撤销或提前失效，重复查询也不会消费或删除验证码。

同一邮箱多封邮件有不同验证码时，按接收时间选择最新一封；同一秒内按邮件 ID 选择后写入的一封。最新一封中有多个不同候选码才返回 `ambiguous`，不会回退使用旧码。未同时提供发件人和主题时，需要验证码提示来识别候选码，避免把普通订单号当验证码；完整旧参数保留原有数字兜底匹配。本机 `read-code.ps1` / `read-verification-code.mjs` 的严格筛选和跨邮件歧义行为不变。

可选 `digits` 为 4 至 12 的整数；不填时按明确提示自动判断长度。`format` 为 `auto`（默认）、`numeric`、`mixed` 或 `letters`，与本机提取规则一致。

成功示例（示例验证码）：

```json
{"status":"found","account":"your-account@qq.com","code":"A1b2C3","received_at":"2026-12-03 02:00:05"}
```

`received_at` 为 UTC。接口不返回主题、正文、附件、邮件 ID 或其他邮箱的任何候选码。

| HTTP | status | 处理方式 |
| --- | --- | --- |
| 200 | found | 使用 code |
| 200 | not_found | 按 retry_after（默认 5 秒）再查，设置总超时 |
| 400 / 415 | invalid_request / invalid_json / invalid_content_type | 核对参数、时区和 JSON |
| 401 | unauthorized | Token 错误、过期或已撤销 |
| 403 | account_not_allowed | 换成该邮箱自己的 Token |
| 409 | ambiguous | 最新匹配邮件中有多个不同码；不要猜测，可提供明确格式/长度或重新发码 |
| 413 | request_too_large | 请求 JSON 上限 4 KB |
| 422 | scan_limit | 缩小 since 时间范围 |
| 429 | rate_limited | 按 Retry-After 等待 |
| 500 / 503 | internal_error / unavailable | 停止高频重试，检查服务 |

## 自动注册的严格取码

旧的邮箱查询接口仍兼容。自动注册应先用同一 Bearer Token 调用
`POST /v1/code/checkpoint`，正文为 `{"account":"your-account@qq.com","site_origin":"https://api.example.com"}`。
返回 `status: "checkpoint"`、`checkpoint`、`account`、`site_origin`、`not_before`、`expires_at` 和 `server_time`。
检查点绑定当前 Token 策略、邮箱、确切站点源和已有邮件最高 ID，有效期五分钟。
客户端必须等待至少 `not_before - server_time` 的时间后，才向目标站点请求验证码，避免秒级收件时间边界混入旧码。

随后查询同一接口 `/v1/code`，正文增加原样保存的 `checkpoint` 和 `site_origin`。
仅接受检查点之后写入、收件时间及原始 `Date` 都不早于 `not_before` 的邮件。
发件域名必须等于站点完整主机名，或邮件中存在该站点确切 HTTPS 源的链接；不猜测父域名、品牌或展示名，也不访问邮件链接。
不含这些关联证据的模板，可明确同时指定准确 `sender` 与 `subject` 关键词作为本站映射。
缺少原始日期、上游时钟落后或无法证明站点归属时返回 `not_found`，不会为了自动化降级取旧码。

严格成功响应另含 `site_origin`、`sent_at` 和 `message_id`。`message_id` 是同一策略下稳定的、不暴露原始 ID 的 HMAC 标识。
客户端应持久化领取记录，在同一事务中绑定任务和验证码；不能把重复读取当作新的注册授权。
多个匹配新邮件含不同验证码时返回 `409 ambiguous`，而不是取最新一封。无效、跨站点或过期检查点返回 `400 invalid_checkpoint`。
接口仍不会消费验证码、修改邮件或发送验证码；同邮箱发码应串行，查询每五秒一次、等待最多两分钟，超时不要自动重发或重新注册。

## 安全与范围

只接受明确 QQ 转发信封标记或 Gmail 转发来源/目标对；仅凭 To/Cc/Delivered-To 推测的来源不会被专用接口授权。缺失、冲突的来源不返回验证码。即使后台看到了一个推测来源，也不一定能在这里取码。
转发邮件头不是原邮箱身份的密码学证明；接口范围基于这些标记，不应作为支付确认或原账号身份认证。Token 本身则严格限制请求的原邮箱、内部接收地址和只读取码操作，不能调用原邮局的邮件列表、管理员或发件接口。

单次检查最多 50 封近期邮件及合计 1 MiB 原文/解压文本；超限返回 scan_limit，不拿不完整结果猜验证码。按接收时间索引查询；不扫描全部历史邮件。每个 Token 每分钟 30 次、每个 IP 每分钟 60 次，Cloudflare 限流为节点级近似限制，不是全球精确计费计数。建议仅等待验证码时每 5 秒轮询，最多等待 2 分钟。
接口不开放浏览器跨域调用，不设置缓存、不记录请求正文或 Token。与邮局仍共享 Cloudflare 账户和 D1 配额，不要持续轮询或公开分享 Token。

## 本机使用与运维

凭据保存在仓库旁 `.private/code-api-tokens.clixml`，Token 用当前 Windows 用户 DPAPI 加密。以下展示命令会输出明文，仅在自己的本机终端运行，勿把输出贴入聊天或日志：

```powershell
.\deploy\show-code-api-access.ps1 -Account 'your-account@qq.com'
.\deploy\call-code-api.ps1 -Account 'your-account@qq.com'
$since = [DateTimeOffset]::Now.ToString('o') # 可选：请求验证码前记录
.\deploy\call-code-api.ps1 -Account 'your-account@qq.com' -Sender 'noreply@example.com' -Subject '验证码' -Since $since
```

首次签发或添加新邮箱：`deploy/prepare-code-api-secrets.ps1 -Accounts 'your-account@qq.com'`。默认复用未过期的既有 Token；带 `-Rotate` 则撤销旧 Token 并生成新 Token。`-RevokeId 十二位ID` 单独撤销。该脚本更新本机加密文件及 GitHub `CODE_API_POLICIES` Secret，随后必须手动触发 `Deploy Aisz Code API` 才会在云端生效：

```powershell
gh workflow run code_api_deploy.yaml --repo yiying6964/cloudflare_temp_email --ref main
```

没有自动更新、定时任务、新数据库表或邮件数据库迁移。Token 到期检查在每次请求时执行，无需定时清理。测试：`node --test scripts/read-verification-code.test.mjs scripts/code-api.test.mjs`，另运行 Worker lint 和独立配置的 Wrangler dry-run。
