# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
- 2026-12-26 · The first screen of AI Contract Review must lead straight to the contract tool: an original-name H1, one concise value sentence with the local-privacy note, File/Paste text tabs and a real upload box or paste area — with — owner's words: "首页工具前有约7行居中文字和一个只是跳到本页工具的主按钮，移动端在选文件处已经超出首屏。把首屏压成原名称大标题、一句简洁价值说明及本地隐私提示、File/Paste text 和真实上传框或粘贴区。文件格式、可提取内容和局限移入工具下说明区，保留原有事实、定位、内链及可见性。去掉仅重复滚到紧邻工具的主按钮或降级成合适的辅助入口。用舒展的桌面宽工作区和清晰的一处主操作，320下首屏能选文件或粘贴，避免嵌套挤压。" — examples, not rules: 首页工具前有约7行居中文字和一个只是跳到本页工具的主按钮; 移动端在选文件处已经超出首屏; 文件格式、可提取内容和局限移入工具下说明区 — why: About seven centered lines of text plus a scroll-only primary button pushed the file picker past the first screen on mobile, so a visitor could not pick a file or paste at 320px. (from owner)
- 2026-12-21 · 本次改版只修页头与首屏排版，保留当前全部已提交的功能和内容。 — owner's words: "本次保留当前待改版全部已提交的功能和内容，在该预览上仅修页头与首屏排版。" — examples, not rules: 仅做上述增量，保留已有增长、登录、支付、价格、数据和业务逻辑; 不改后台、部署或统计 — why: The operator wants an incremental fix on the current preview rather than a rebuild. (from owner)
- 2026-12-21 · The site keeps its English language, guide flow-back, anonymous local input and report export. — owner's words: "保留英文、指南回流、匿名本地输入与报告导出。" — why: These are existing behaviors the operator explicitly wants preserved through the fix. (from owner)
- 2026-12-20 · PDF 解析与 DOCX 导入失败必须可在恢复网络后于原页面按原按钮真实重试：不重新选文件、不刷新页面，解析用显式新建的浏览器 Worker（PDFWorker({port})）避免单例污染，失败及时报错并清理监听与任务；提示只说保留文件、联网后再按 Review contract，不展示内部错误或网址，损坏/扫描/加密 PDF 不当网络错误。 — owner's words: "继续同项，恢复网络后原页重试必须能重新加载 PDF 解析器。" — examples, not rules: lib/contract-file.ts; ver_641775b7-a56; mammoth/mammoth.browser — why: 此前 worker 脚本被阻断后 PDF.js 缓存 rejected Promise，重试永远失败，DOCX 也显示内部 chunk 加载错误。 (from owner)
- 2026-12-16 · 保留双版本对照和原文定位，让变更内容与新旧金额、日期等易于辨别；保留本地处理和导出。 — owner's words: "保留双版本对照和原文定位，让变更内容与新旧金额、日期等易于辨别。保留本地处理和导出。" — examples, not rules: 新旧金额、日期 — why: These are explicit capabilities and presentation goals the operator wants preserved for AI Contract Review. (from owner)
- 2026-12-16 · 按已准备好的修复提案生成预览：单份合同时主输入区占满可用宽度，恢复结果摘录对比度、长编号折行和手机套餐表布局，保留对比、原文定位、下载及全部其他功能和状态，只出预览等人工验收，不发布、不动自动化。 — owner's words: "只生成预览，等待人工验收，不发布，不调整自动化。" — examples, not rules: 保留两份合同对比、原文定位和下载; 保留其他功能、SEO、用户数据、登录、分析、销售状态、价格和额度 — why: 操作员要求本轮按提案修复并人工验收后再决定发布。 (from owner)
- 2026-12-16 · This site must offer visitor Google sign-in on every tier including the free one, with anonymous free use staying fully local and no paid requests, and plans, payment settings and the main tool left untouched. — owner's words: "Owner explicitly requires visitor Google login on this site including the free edition. Keep anonymous free use fully local with no paid requests. Do not change plans, payment settings or the main tool." — examples, not rules: /api/auth/config; /api/auth/me; /api/auth/google/start; /api/auth/google/callback — why: The owner explicitly requires Google login for all visitors while keeping the free tier free of paid calls and the product unchanged. (from owner)

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-26 · QA keeps finding: site-outcome:payment-webhook: POST /api/pay/webhook answered 503 to a checkout.session.completed event with a wrong signature: that is the route failing, not a refusal (the provider would retry it). Che — why: it blocked 2 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 2×] (from run_b5ebfcaf-46e-infra-qa)
- 2026-12-21 · trial_task settlement (backend/trial-task.mjs, migration 0006) is ready and verified with mocks, but no server job calls it: deep reviews answer auth_required and the free reader runs on the visitor's device, so zero tri — why: Device work has no reliable server evidence and must not be settled from page claims or lane; do not invent rows to fill the gap. (from run_84611834-806)
- 2026-12-21 · QA keeps finding: commerce:google-sign-in: the Google sign-in control is on the page but never visible to a visitor — why: it blocked 3 QA rounds; fix its cause, and check an earlier fix did not bring it back [seen 3×] (from run_dbef52ac-da5-infra-qa)
- 2026-12-20 · 首页 Evergreen Reading Desk 草稿已通过 check_design（0 findings）与 self_check_draft（0 blockers），但 render_draft 因 owner_browser_unavailable:cloud_browser_held 未能执行，桌面与手机像素及截图尚未实测。 — why: render_draft 明确返回 cloud_browser_held；下一轮浏览器可用时优先以 edits 为空重绘该草稿并按反模板清单实测，不得引用未测截图结论。 (from run_8ffd92b2-31b-design)
- 2026-12-16 · 首页首屏仍未渲染：两轮 render_draft 均因 owner_browser_unavailable 失败，契约已通过（check_design passes:true）、草稿源码自检已通过，但像素/响应式/截图从未实测。 — why: 下一轮浏览器可用时应优先 render_draft 画首页首屏并按反模板清单核对，不得引用任何截图实测声明。 (from run_b0bf042c-c1b-design)
- 2026-12-15 · 站长浏览器不可用时应保留首页草稿与源码自检结果，但不能声称完成截图、响应式或像素实测。 — why: render_draft 明确返回 owner_browser_unavailable；本轮只能取得 self_check_draft 的源码检查与 check_design 的契约通过结果。 (from run_05d78682-ebc-design)

## Lessons
- 2027-01-01 · Webfonts load via one mechanism only: PageRenderer emits <link rel="preload" as="style" data-site-webfont> for config.fontLinks (IBM Plex Sans 400;700, Zilla Slab 600;700, display=swap) and components/Webfonts.tsx promot — why: Patrol chg_ux_4de55f87599650cf: blocking Google Fonts CSS held LCP to 8s. Verified on served dist: all 13 pages have zero blocking font stylesheets; with the font host delayed 6s h1 paints in 215ms; offline the Georgia/Arial fallbacks paint with no JS errors;  (from run_361b83da-862)
- 2026-12-27 · Stripe pinned version 2026-01-28.clover: POST /v1/promotion_codes takes promotion[type]=coupon, promotion[coupon]=<coupon id> and top-level restrictions[first_time_transaction]=true (not coupon= or nested promotion[restr — why: This account's live plus intro promo (PLUS1INTRO) only created with that shape; older coupon= form returns parameter_unknown. (from run_6cbbf9fc-6c5)
- 2026-12-16 · render_draft/self_check_draft 的 pages 参数只认引擎路由表里的路由，首页必须留空（不传 pages）；route_compositions 树内不得混入非法杂键（如 "group": true），会被 sanitizer 静默丢弃。 — why: 本站两次以 pages:"/" 调用被拒；法律页树改为 shell 直下 children 形态后通过。 (from run_b0bf042c-c1b-design)
- 2026-12-16 · tool 节点的 capability 只认 capability_bindings 的 id；tool_specs 与绑定并用时 id 必须不同（tool_specs 留验收案例，绑定供树与 route_states 引用），否则报 "composition_ast declares no tool node"。 — why: 本站 check_design 曾反复返回该发现；改树指向 bench-review/bench-compare 绑定 id 后才通过。 (from run_b0bf042c-c1b-design)
- 2026-12-15 · 控件与状态规格必须写进实际设计正文；仅在机器契约里增加顶层 components 字段不能解除校验器的组件说明发现。 — why: 本轮多次只改 components 字段仍返回同一发现，恢复包含 primary、secondary、not-ready、upload、input、select、slider 及状态的完整中文正文后才通过。 (from run_05d78682-ebc-design)
