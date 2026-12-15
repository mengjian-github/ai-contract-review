# Site memory

<!-- site-memory/1 -->

What this site's agents (the engineer, its repairs, the designer and the maker) decided and learned, so a mistake fixed once stays fixed.
Every build, repair and design run reads it first. It is your file: edit, add or delete any line, and add sections of your own.
One line per entry: `- date · what — why: reason (from where)`.
An owner decision that relays your words reads `- date · intent — owner's words: "…" — examples, not rules: … — why: …`: your words kept verbatim, the intent in one sentence, and what you named only as an example.

## Owner decisions
_(none yet)_

## Never do
_(none yet)_

## Product decisions
_(none yet)_

## Open issues
- 2026-12-15 · 站长浏览器不可用时应保留首页草稿与源码自检结果，但不能声称完成截图、响应式或像素实测。 — why: render_draft 明确返回 owner_browser_unavailable；本轮只能取得 self_check_draft 的源码检查与 check_design 的契约通过结果。 (from run_05d78682-ebc-design)

## Lessons
- 2026-12-15 · 控件与状态规格必须写进实际设计正文；仅在机器契约里增加顶层 components 字段不能解除校验器的组件说明发现。 — why: 本轮多次只改 components 字段仍返回同一发现，恢复包含 primary、secondary、not-ready、upload、input、select、slider 及状态的完整中文正文后才通过。 (from run_05d78682-ebc-design)
