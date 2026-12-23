# y24_workhelper（工作助手）重构评估与视觉设计方案

> 撰写日期：2026-12-21  
> 当前状态：**只读评估稿，尚未改动任何源码，也未执行任何 Git 操作**  
> 基线事实：前端 Vitest **20 个测试文件 / 200 用例全绿**（本次实跑验证）；Rust 后端 **14 个模块 / 10 条 SQLite migration**，历史终验基线 **109 passed / 0 failed / 2 ignored**；当前目录**尚未初始化 Git 仓库**。

---

## 1. 重新理解你的项目：这不是通用 Todo，而是「铁路工程设计师的多线并行外脑」

如果把 y24_workhelper 当作普通「清单软件」去重画 UI，一定会做错。结合多年工程工作记录格式规范、需求文档与全部源码后，这个产品的真实画像非常清晰：

### 1.1 核心业务本质
- **服务对象与工作形态**：一位同时并行 **5–12 个工程项目**的铁路通信设计师。项目跨越数年（如 `#滨海`、`#西站枢纽`、`#南昆`、`#北线咨询`），其间穿插短期任务项目（江北站、南港站）和个人事务（报销、出差、个人事务、个人项目）。
- **三维任务模型**：每一条任务都不是孤立的一句话，而是 **`项目 × 阶段 × 动作类型`** 的立体坐标：
  - **阶段链（有序）**：`可研 → 初步设计 → 施工图 → 施工配合 → 验收 → 清概 → 归档`（Phase 5 已改为 DB 驱动有序链，支持自定义与重排）。
  - **动作类型**：`素材 / 概算 / 互提 / 图纸 / 审查回复 / 联系单 / 变更 / 会议 / 出差 / 报销 / 甲供 / 其他`。
- **流转链与催办等待关系**：工程任务天生是长链协作——比如施工图流转（`互提资料 → 画图 → 审查 → 按意见修改 → 盖章 → 发送 → 现场配合`）、变更设计 8 步流转，以及大量 `---联系人---状态---` 催办/等回复（如「西站枢纽房建变更素材概算 ---发陈明询问ing---」）。

### 1.2 两大生存级「10 倍点」
1. **10 秒无感录入**：把填表 2 分钟压到一句话 / 一段微信粘贴 / 一张截图粘贴。后端走 **AI 增强 + Rust 规则引擎兜底** 双层解析，顺带自动完成 `#滨海施工图 → 项目「滨海」+ 阶段「施工图」` 剥离归并、出差时间段草稿识别（`TripDraft`）和同项目相似任务查重提醒。
2. **欠账与阻塞零漏网**：彻底消灭「西站枢纽联系单挂 18 天没人记得」「南昆视频联系单挂 30 天」这种隐性失控；同时在总览工作台贯彻了一条极好的情绪设计原则——**「正面数字做大，负面数字做小；0 是成就（`✓ 清零`），不是空值」**。

### 1.3 独特的生态边界
- **单机本地优先 + SQLite 唯一真源**：前端永不直接碰数据库，全部经 Tauri Command 通信。
- **微信复制粘贴桥（替代笨重云同步）**：出站靠 Rust 模板渲染「今日速报」一键复制发给微信；入站靠随手文本/截图粘贴回软件批量拆解入库。
- **Obsidian 单向生态 + `[[双链]]` 知识网络**：按 `tasksPluginEmoji` 格式单向导出只读副本（`2026_导出.md`、`会议记录.md`），并在应用内通过纯文本 `[[20260810概算审查会]]` 零新表派生出跨**任务 / 会议 / 出差**三者的双链网络。

---

## 2. 资产盘点与架构评估：什么极其优秀必须保留，什么应当重做

这套代码最难得的地方在于：**工程底座非常扎实，业务与视觉高度解耦**。换整套视觉壳层甚至更换 UI 组件库，业务逻辑几乎可以零损伤平移。

| 分层 | 代表文件 | 评估等级 | 处置策略 | 依据说明 |
|---|---|---|---|---|
| **Rust 后端全量** | `src-tauri/src/*.rs`（14 模块）<br>`src-tauri/migrations/0001..0010.sql` | ⭐⭐⭐⭐⭐ 黄金资产 | **100% 原样保留** | 包含 `db`, `commands`, `parser`, `importer`, `exporter`, `brief`, `ai`, `digest`, `flow`, `phase`, `tags`, `meetings`, `meeting_md`, `trips`。API Key 走 Windows Credential Manager 不落盘；双层 `Option` 区分「不传」与「清空」；`sort_order` 分数插入防漂移；双链改名 SQL 级联更新；109 个单测背书。 |
| **前后端契约与状态层** | [api.ts](src/api.ts)<br>[store.ts](src/store.ts) | ⭐⭐⭐⭐⭐ 黄金资产 | **100% 原样保留** | TS 类型与 Rust serde `camelCase` 严格对齐；Zustand 分 `useNavStore` / `useAlertStore` / `useTaskStore` / `useMeetingStore` / `useTripStore`，带定位信号（`focusTaskId` / `focusMeetingId` / `focusTripId` / `focusWikiTopic`）与增量更新。 |
| **前端纯函数业务层** | `src/lib/*.ts`（19 个模块） | ⭐⭐⭐⭐⭐ 黄金资产 | **100% 原样保留** | 20 个测试文件 / **200 个 Vitest 用例全绿**。统计口径（`overview-helpers`）、分组（`today-groups`）、速报一致性契约（`brief-consistency.test.ts`）、碰撞与分数插入（`board-helpers`）、双链索引（`wikilink-helpers`）、查重（`dup-helpers`）全部独立可测。 |
| **交互组件（逻辑层）** | [QuickInput.tsx](src/components/QuickInput.tsx)<br>[QuickConfirmModal.tsx](src/components/QuickConfirmModal.tsx)<br>[BatchConfirmModal.tsx](src/components/BatchConfirmModal.tsx)<br>[EditTaskModal.tsx](src/components/EditTaskModal.tsx)<br>[TaskRow.tsx](src/components/TaskRow.tsx)<br>[TagManager.tsx](src/components/TagManager.tsx) | ⭐⭐⭐ 过渡资产 | **保留状态机，重绘 DOM 与交互** | `submittingRef` 防重提交、IME 组合态保护、截图粘贴校验、乐观更新回滚、`memo` + 模块级 `POINTER_ACTIVATION` 防 200 行拖拽卡顿（实测按下重渲染 400 行/1396ms → 0 行/199ms）这些坑都已踩平，必须保留；视觉与交互载体彻底重做。 |
| **主题与页面视觉壳层** | [theme.ts](src/theme.ts)<br>[global.css](src/global.css)<br>[App.tsx](src/App.tsx)<br>`src/pages/*.tsx`（12 页） | ⭐ 视觉负债 | **推倒重做** | 这是「功能满意但视觉始终不满意」的真正根源，详见第 3 节。 |

**核心结论**：你不需要「重写软件」，只需要**给一颗 90 分的引擎换上一副配得上它的桌面级车身与内饰**。

---

## 3. 深度视觉诊断：为什么功能都对，你却始终觉得「不好看、不耐看」？

通读全部页面与样式代码，并对照此前的可视化比稿稿件，现状有 **7 个非常具体的结构性病灶**：

### 病灶 1：双主题精神分裂，像两个软件硬拼在一起
- [OverviewPage.tsx](src/pages/OverviewPage.tsx#L14-L26) 局部硬编码了一套独立配色：冷灰白底 `#F8F9FB`、靛蓝 `#5B5FC7`、陶土橙 `#D97643`、圆角 `16px`、细腻边框 `#EDEDEF`。
- 但只要切到 `今日`、`列表`、`项目`、`看板`、`日历` 任意一页，瞬间跳回 [theme.ts](src/theme.ts#L11-L39) 的另一套语言：深青 `teal.7 (#0c8599)`、底色 `#f4f5f7`（[App.tsx](src/App.tsx#L91)）、圆角 `12px`、以及大量 Mantine 默认蓝色/灰色/橙色 `Badge`。
- **体感后果**：首页温和精致，点进工作页立刻变成廉价后台，心理落差极强。

### 病灶 2：字号暴力放大 + 首选微软雅黑，丢失桌面工具的「精密感」
- 2026-08-12 为了治「密」，[theme.ts](src/theme.ts#L14-L23) 把字号阶梯整体拉大：`xs: 14px`、`sm: 16px`、`md: 18px`、`lg: 20px`、`h3: 26px`，字体首选 `"Microsoft YaHei UI"`。
- 在 `1200×800` 的桌面窗口（[tauri.conf.json](src-tauri/tauri.conf.json#L16-L17)）里，16px 微软雅黑搭配 Mantine 默认 `size="xs"` 的紧凑按钮与下拉框，比例彻底失调——既显得粗笨（「老人机/网页表单感」），又降低了有效信息密度。
- **本质规律**：舒服≠把字放大；**舒服 = 克制的正文（14–14.5px）+ 清晰的辅字层级（12px）+ 恰当的字重差 + 呼吸留白 + 更现代的中西文混排字体**。

### 病灶 3：12 项一级导航平铺，无分组、无图标、无视觉锚点
- [App.tsx](src/App.tsx#L20-L33) 把 12 个入口从上到下一字排开：总览 / 今日 / 列表 / 项目 / 看板 / 日历 / 联系人 / 会议 / 出差 / 双链 / 待确认 / 设置。
- 全是纯文字 `NavLink`，**零图标、零语义分组、无底部锚定区、不支持折叠**。每次切换视图都在扫描一列等长中文词，既耗眼力，又像刚搭好的原型骨架。

### 病灶 4：Mantine 开箱即用的「企业后台塑料感」
- 几乎所有页面都在直接堆叠默认控件：`<Paper withBorder shadow="xs">` 套 `<Select size="xs">` 套 `<SegmentedControl>` 套 `<Badge variant="light">`。
- 到处是 `1px` 生硬实线框（尤其 `SettingsPage`、`TagManager`、`AiSettings`、`BoardPage`），缺乏「底面—画布—卡片—浮层」的柔和色阶与微透明边框质感，视觉重心扁平。

### 病灶 5：任务行次行「碎字串珠」+ 常驻红/绿文字操作 + 原生 Emoji 杂音
- [TaskRow.tsx](src/components/TaskRow.tsx#L65-L188) 的 R3 双行虽然解开了单行拥挤，但每行底部**永远常驻**一长串灰字与彩色操作链接：`施工图 · 第 2/7 步 · 推进▸ · 高 · 张三 · 📄 文件名.pdf · 📅 8月例会 · 编辑 · 删除`。
- 当列表里有几十上百条任务时，屏幕被无数个**红色「删除」**、**青绿色「编辑」**和 Windows 原生彩色系统 Emoji（`📅` `📄` `✏️` `🗓` `👏`）切得极其零碎，眼睛完全无法安静落在任务标题本身。

### 病灶 6：高频操作仍依赖「重弹窗 + `window.confirm`」，且编辑能力有缺口
- 改个截止日、调个优先级、看完整备注、推进流转，都要点「编辑」弹出带 8 个输入框的 [QuickConfirmModal.tsx](src/components/QuickConfirmModal.tsx)。
- 删除任务（[TaskRow.tsx](src/components/TaskRow.tsx#L43)）、删除会议、删除出差、推进项目阶段（[ProjectsPage.tsx](src/pages/ProjectsPage.tsx#L81)）仍在使用浏览器原生的丑陋 `window.confirm()`，瞬间打断桌面软件的沉浸感。
- 更关键的交互缺口：[EditTaskModal.tsx](src/components/EditTaskModal.tsx#L12) 注明「备注（description）的自由文本不在表单内，保持原值不动」——**已录入任务的备注正文竟然只能悬浮 Tooltip 查看，无法直接编辑**。

### 病灶 7：多维视图缺少桌面原生表现力
- **主从分栏页**（[ProjectsPage](src/pages/ProjectsPage.tsx)、[ContactsPage](src/pages/ContactsPage.tsx)、[WikilinksPage](src/pages/WikilinksPage.tsx)）：统一用生硬的 `w={260}` + `borderRight: 1px solid gray-3` + `gray[2]` 灰块选中态，缺少过滤搜索与层次感。
- **看板页**（[BoardPage.tsx](src/pages/BoardPage.tsx)）：4 列平铺灰槽（`gray[0]`）加方块白卡，没有列状态色温、没有流转进度微条、没有落点插入指示线。
- **日历页**（[CalendarPage.tsx](src/pages/CalendarPage.tsx)）：直接裸用 `@mantine/dates` 的 `<Month size="xl">`，跨天出差只能每天重复贴一个 `TripChip`，完全没有「跨天连续横条」的日程美感。
- **会议页**（[MeetingsPage.tsx](src/pages/MeetingsPage.tsx)）：写长篇 Markdown 会议纪要并对照决议转任务，却被塞进一个 `size={840}` 的弹窗里操作，空间局促且来回开关极累。

---

## 4. 全新视觉与交互重塑方案：「精密静谧工程桌面（Warm Precision Studio）」

### 4.1 设计定位（Design Read）
> **Reading this as:** 面向铁路工程设计师的单机多线并行工作台，采用 **温润精密的静谧桌面语言（Things 3 的呼吸感 × Linear 的键盘流精密层级 × Craft / Notion Calendar 的纸感与时间表达）**。

明确摒弃的默认套路：
- 不要 AI 蓝紫霓虹渐变 / 炫光暗黑风（每天看 8 小时办公眼睛累）。
- 不要营销落地页式的夸张大标题和虚空留白（这是高频生产力工具，需要平衡密度与呼吸）。
- 不要任何 Windows 原生彩色系统 Emoji（`✏️` `📄` `📅` `🗓` `👏` 全部替换为统一线宽矢量图标 `@phosphor-icons/react`）。

### 4.2 技术栈改造路线对比（推荐路线 A）

| 对比维度 | **路线 A（推荐）：Tailwind CSS v4 + Radix 无头原语 + Phosphor Icons + Motion** | 路线 B（保守）：保留 Mantine 仅换皮覆盖 |
|---|---|---|
| **视觉上限** | **极高**：完全掌控 1px 微边框、色阶、阴影、圆角、交互态，零「Mantine 后台味」残留 | 中低：始终受限于 Mantine 表单/Select/Modal/Month 的内置 DOM 结构与 CSS 变量优先级 |
| **迁移风险** | **低**：纯逻辑 100% 在 `src/lib` + `store.ts` + `src/api.ts`，页面共 12 个、组件共 9 个，体量小且清晰 | 低 |
| **日历与看板** | `dayjs` 自绘 42 格月历仅需约 80 行代码，**原生支持跨天出差连续色带**；`@dnd-kit` 保留全部拖拽算法 | `@mantine/dates` 无法优雅画跨天横条，必须 hack DOM |
| **长期维护与包体积** | CSS 原生 Token + 按需无头组件，构建更快、样式更干净，后续加新视图极轻松 | 容易变成 CSS `!important` 与 Mantine 升级补丁的泥潭 |
| **额外依赖** | 新增：`tailwindcss`、`@tailwindcss/vite`、`@radix-ui/react-*`（仅用 Dialog/Popover/Select/Tabs/Tooltip/DropdownMenu）、`@phosphor-icons/react`、`motion`；完成后卸载 `@mantine/*` | 仍需引入图标与动效库 |

> **建议**：既然打算大作修改且现状会用 Git 分支完整保留，**直接走路线 A 一次到位**，性价比和最终观感远超在 Mantine 上反复贴创可贴。

### 4.3 完整视觉 Token 体系

#### 色彩系统：两套精选方案供开工前拍板（全站统一锁定，终结双主题割裂）

**方案 1（主推）：「石纸与深靛 Ink & Slate」** — *冷静精密，承接你原本在总览页认可的靛蓝 + 陶土橙情绪基因*

| Token | 色值 | 用途 |
|---|---|---|
| `--bg-canvas` | `#F2F3F6` | 应用窗口最外层 & 左侧导航底（微冷石灰，原生云母质感） |
| `--bg-surface` | `#FAFBFD` | 右侧圆角内嵌主工作区底面（避免纯白刺眼） |
| `--bg-elevated` | `#FFFFFF` | 内容卡片、任务组卡、看板卡、命令浮层、抽屉 |
| `--bg-subtle` | `#F4F5F8` | 次级浅底（筛选条激活底、折叠条、输入槽） |
| `--border-hairline` | `rgba(15, 23, 42, 0.07)` | 卡片/画布外轮廓 |
| `--border-divider` | `rgba(15, 23, 42, 0.045)` | 卡片内任务行分隔线 |
| `--text-primary` | `#111827` | 页面标题、任务主标题、关键数字 |
| `--text-secondary` | `#4B5563` | 导航文字、次级标签、正文描述 |
| `--text-muted` | `#8E95A2` | 日期、项目次要标签、占位符、辅助提示 |
| `--accent` | `#3F4CE0` | **全站唯一主强调色**：焦点环、激活导航条、主按钮、Hero 完成数 |
| `--accent-soft` | `#EEF0FD` | 强调色极淡衬底 |
| `--warm` | `#D97736` | **情绪点缀**：今日热力边框、高优勾选环、成就鼓励语 |
| `--semantic-overdue` | `#D9383A` / 浅底 `#FEF2F2` | 逾期（低饱和稳重红） |
| `--semantic-due` | `#C77A08` / 浅底 `#FFFBEB` | 今日到期 / 待确认提示（琥珀） |
| `--semantic-blocked` | `#6D5CAE` / 浅底 `#F5F3FF` | 阻塞 / 等待回复（沉静紫灰，与逾期红明确区分） |
| `--semantic-done` | `#1D9A55` / 浅底 `#EFFAF3` | 已完成 / `✓ 清零` 成就态（森绿） |

**方案 2（备选）：「暖砂与松烟墨 Pine & Warm Stone」** — *偏 Craft / 纸质工程手账的温润耐看感*

- 外底 `--bg-canvas`: `#EFECE6` / 主面 `--bg-surface`: `#FBF9F5` / 卡片 `#FFFFFF`
- 主强调色 `--accent`: `#1F5E5B`（深松青墨，沉稳有工程图纸气质，替代原有刺眼亮 teal）
- 情绪点缀 `--warm`: `#C86D3B`（赤陶） / 主文字 `#1C1B18`

> **铁律**：无论选方案 1 还是方案 2，**全站 12 个页面严格锁定同一套 CSS Token**，不再允许任何页面局部硬编码第二套主题色。

#### 字体与桌面精密字阶
- **字体栈**：
  - 正文无衬线：`"Inter", "MiSans", "HarmonyOS Sans SC", "PingFang SC", "Microsoft YaHei UI", system-ui, sans-serif`（Windows 端可按需检查本机已装字体或轻量子集回退，西文与数字前置确保字偶距和比例极佳）。
  - 等宽数字/日期/双链码：`"JetBrains Mono", "Cascadia Mono", Consolas, monospace` + 全局 `font-variant-numeric: tabular-nums`。
- **精密字阶（替代当前笨重的 16px 基准）**：

| 层级 | 字号 / 行高 | 字重 | 字距 | 应用场景 |
|---|---|---|---|---|
| Hero 数字 | `42px / 1.05` | `700` | `-0.03em` | 总览「今日完成」大数字 |
| 页面标题 | `22px / 1.3` | `700` | `-0.02em` | 各页面顶部标题、项目/双链详情标题 |
| 卡片/模块标题 | `14px / 1.4` | `600` | `-0.01em` | 总览 Bento 卡头、抽屉标题 |
| **任务主标题 / 正文** | **`14.5px / 1.55`** | **`450–500`** | `0` | `TaskRow` 标题、会议纪要正文、输入文字 |
| 控件 / 导航 | `13px / 1.4` | `500` | `0` | 侧栏入口、按钮、筛选胶囊 |
| 分组头 | `12px / 1.4` | `600` | `+0.06em` | 「要事」「未来一周」「进行中」等分组小标 |
| 辅助元信息 | `12px / 1.45` | `400–500` | `0` | 截止胶囊、阶段、流转步数、联系人、热力轴 |

#### 圆角、阴影与空间架构（Inset Rounded Canvas）
- **外壳材质**：桌面窗口采用 **「侧栏融底 + 主画布内嵌圆角面板」**（侧栏无生硬实线右边框；主内容区 `margin: 8px 8px 8px 0`、`border-radius: 14px`、`border: 1px solid var(--border-hairline)`、`box-shadow: 0 1px 2px rgba(15, 23, 42, 0.03)`）。
- **圆角比例尺（严格锁死）**：画布面板 `14px` → 卡片/命令舱 `12px` → 看板卡/浮层 `10px` → 按钮/导航项 `8px` → 胶囊徽标 `6px`（或状态圆点 `9999px`）。
- **阴影规则**：全站禁止纯黑重阴影；统一使用带微冷/微墨色相的极轻漫射阴影（浮层 `0 12px 32px rgba(15, 23, 42, 0.08), 0 1px 3px rgba(15, 23, 42, 0.04)`）。
- **图标体系**：全局统一 `@phosphor-icons/react`（`size={15..18}`，`weight="regular"`，激活态可切换 `duotone` 或 `fill`），彻底移除原生彩色 Emoji。
- **克制动效（`motion/react`）**：
  - 统一弹簧曲线：页面/抽屉 `[0.22, 1, 0.36, 1]`（220–280ms）；
  - 仅在有意义的反馈节点触发：任务勾选划线回弹、侧栏选中背景 `layoutId` 滑块、右侧详情抽屉平滑滑入、看板拖拽浮起倾角、命令面板微缩淡入。

---

## 5. 核心界面与交互逐页重设计（Before → After）

### 5.1 应用外壳与分组侧栏（`AppShell` + `Command Palette`）

- **现状**：12 个纯文字入口平铺无图标，无全局命令入口，主区无圆角内嵌层次。
- **重设计**：
  - 左侧栏 `212px`（支持一键收起为 `56px` 图标栏），重构为 **3 组语义分区 + 底部固定区**：
    ```text
    [工作助手 Logo Mark]          [折叠图标]
    [ ⌕ 搜索或跳转…  Ctrl+K ]    ← 全局快速跳转按钮

    专注
      ◈  总览
      ◎  今日            (逾期/到期微点)
      ◴  待确认          (仅 >0 时显示琥珀数字胶囊)

    视图
      ☰  列表
      ▥  看板
      ◰  日历

    脉络
      ◫  项目
      ◯  联系人
      ▤  会议
      ✈  出差
      ∞  双链

    ────────────────────────
      ⚙  设置
    ```
  - 选中态采用 `layoutId` 白底微阴影胶囊 + 左侧 `2.5px` 主强调色短竖条，切换如丝般顺滑。
  - 新增轻量 **`Ctrl+K` 命令面板**：按标题搜任务、秒跳项目/联系人/双链、一键「复制今日速报」、一键「新建任务」。

### 5.2 全局快速录入舱（`QuickInput`）

- **现状**：套着 `2px` 绿框的裸 `Textarea`，解析中上方塞一条粗条纹 `<Progress>`，且只在总览/今日页可见。
- **重设计**：
  - 视觉形态升级为 **「悬浮命令舱」**：白底圆角 `12px` + 微阴影；聚焦时呈现柔和 `accent` 细光环；占位提示精简为自然引导语，下方极小灰字展示可点击的语法微提示（`#项目` `明天` `@联系人` `出差 10.9-10.12` `Ctrl+V 截图`）。
  - AI 解析中：取消生硬的进度条，改为边框/顶部 2px 精致 **Shimmer 流光动画** + 右侧轻量 `AI 解析中…` 微状态指示（继续保留锁定输入防并发的良好逻辑）。
  - 随处可用：任意页面按 `Ctrl+N` 可唤起居中的 **Spotlight 录入浮层**，记完即走，不打断当前在看的日历/项目/会议。

### 5.3 任务行（`TaskRow`）+ 右侧详情抽屉（`TaskDetailDrawer`）

- **现状**：双行常驻大量碎字、`编辑/删除` 彩色文字和原生 Emoji；改属性要开 8 输入框巨型弹窗；**无法编辑自由备注正文**；删除走 `window.confirm`。
- **重设计**：
  ```text
  ○  联系单回复：站台雨棚基础变更   [阻塞·等回复]     [今天]  ● 滨江站改
     配合 · 施工图 2/7 ▸ · 张三/李四 · 雨棚变更单.pdf · 8月例会
                                             (Hover 浮现：[推进] [改期] [详情] [⋯])
  ```
  - **定制圆形勾选框**（Things 3 质感）：普通为 `1.5px` 柔和灰环，高优先级带琥珀描边环，点击时微弹打勾并流畅划线淡出（保留 0.55s 优雅过渡）。
  - **主行彻底纯粹**：标题 `14.5px` 深墨色主角；阻塞标签为低饱和紫灰紧凑胶囊（悬浮气泡直接显示 `blockedReason`）；右端固定对齐「日期胶囊」与「项目色点 + 项目简称」。
  - **次行按需安静呈现**：全部用 `12px` 柔和灰字 + `13px` 线性 Phosphor 微图标；任务没有任何附加字段时，**直接折叠成清爽的单行！**
  - **渐进披露操作**：彻底移除每行常驻的「编辑」「删除」文字；悬停时右侧滑出 3–4 个精致小图标按钮（推进流转、快速改期 Popover、展开详情抽屉、更多菜单内含**行内二次确认气泡删除**，彻底消灭 `window.confirm`）。
  - **全新 `TaskDetailDrawer`（400px 右侧平滑抽屉）**：点击任务标题即展开，随改随存——包含标题直编、状态/优先级胶囊切换、项目/阶段/动作类型选择、**可视化流转步进点（直接点下一步推进）**、**补齐目前缺失的完整 Markdown 备注（`description`）编辑区**、关联文件名与会议双链标签管理。

### 5.4 总览工作台（`OverviewPage`）

- **现状**：视觉方向最好的一页，但卡片边框偏平、缺少趋势与比例可视化、局部色值与全站割裂。
- **重设计（保留「正面做大、负面做小、0 是成就」核心哲学）**：
  - 统一接入全局 Token，移除局部 `C` 常量。
  - **顶部问候带**：左侧 `早上好 / 下午好` + 一句克制人性化的摘要；右侧融入近 7 天完成柱状微图（带数值悬浮提示）+ 一键「复制今日速报」次按钮。
  - **Bento 第一行**：Hero 卡「今日完成」左大数字 + 右柔和进度环 + 极淡 `--accent-soft` 径向微光底纹；右侧 2×2 风险小格（逾期 / 今日到期 / 阻塞 / 待确认），清零态渲染为森绿微光成就徽章。
  - **Bento 第二行**：左 `7/12`「从一件事开始？」（升级为可直接勾选完成或点开详情抽屉的真实轻量任务项，不再只能跳转到列表页）；右 `5/12`「近 8 周完成热力」（增大单元格精致圆角与悬浮日历卡片 Tooltip）。
  - **Bento 第三行**：左 `8/12`「项目一览表」（新增**迷你堆叠结构条**：直观一眼看出每个项目的 进行中 / 待办 / 逾期 占比，并点击直接定位到该项目详情页）；右 `4/12`「需要关注」（逾期与阻塞分栏，显示天数与原因，点击直开右侧任务详情抽屉）。

### 5.5 今日视图（`TodayPage`）

- **现状**：标题下方除了焦点输入框，还横亘一条与下方「要事卡」信息完全重复的刺眼红色 `<Alert>`；页面宽度 `760px` 略窄。
- **重设计**：
  - 内容区调整为舒适阅读宽度 `max-w-[820px] mx-auto`。
  - **去掉冗余 `<Alert>` 横幅**（逾期/阻塞数量直接温和呈现于「要事」卡头部角标，不再把同一句话说两遍）。
  - 「要事」卡采用 `3px` 极细左侧导引色条（逾期红 / 今日到期琥珀）区隔层次，视觉一眼锁定今天最要紧的事。
  - 顶部右上角「生成今日速报」点击后原地反馈轻量 Toast + 按钮微动效（`✓ 已复制，可粘贴到微信`）。
  - 「未来一周」「进行中」「今日已完成」「其他未完成」分明呼吸，低优先级区块默认保持安静收起态。

### 5.6 列表视图（`ListPage`）与看板视图（`BoardPage`）

- **列表页**：
  - 顶部工具栏重排为干净紧凑的 **Filter Bar**：搜索框（`Ctrl+F`）+ 紧凑胶囊筛选器（项目 / 状态 / 优先级 / 时间）+ 右侧「排序（手动/截止日/优先级）」「分组（状态/项目）」分段切换。
  - 激活筛选时显示「已锁定手动排序」精致小锁图标 Tooltip + 一键「清空筛选」按钮；手动模式下拖动手柄仅在悬停行左侧安静浮现（避免平时满屏 `⠿` 点阵噪点）。
- **看板页**：
  - 保留 Phase 5 修复的全部拖拽核心算法（`pointerWithin → rectIntersection`、整列 droppable、分数插入 `sort_order`、拖动置阻填原因弹窗）。
  - 视觉升级：四列（待办 / 进行中 / 阻塞中 / 近 7 天完成）列底使用极淡 `--bg-subtle` 与微圆角槽；列头带语义圆点 + 数量胶囊 + 「已完成」列柔和弱化；卡片改为 `10px` 圆角白卡，底部增加**微缩流转进度条**与联系人首字小圆章；拖拽经过时渲染清晰的 **`2px` 靛蓝插入指示线**，`DragOverlay` 增加 `rotate(1.5deg)` 与悬浮深投影，物理手感质变。

### 5.7 日历视图（`CalendarPage`）

- **现状**：裸用 `@mantine/dates` `<Month size="xl">`，视觉呆板且跨天出差逐日重复堆叠。
- **重设计**：
  - 用 `dayjs` **自绘全高自适应 7 列月历网格**（仅约 80 行纯逻辑），线条极细、今日日期用主色实心圆标高亮、非本月日期柔和淡化。
  - **杀手级视觉升级**：出差记录渲染为真正的 **跨天连续圆角色带（Multi-day Spanning Bar）**（暖琥珀浅底 + 左侧深条 + 标题/地点），跨周自动平滑衔接！
  - 任务截止条目使用简洁的色点横条，点击日期格子平滑滑出右侧「当日日程抽屉」（含当日截止 / 当日完成 / 当日出差三段，直接操作不跳页）。

### 5.8 工程脉络与记录页

- **统一 Master-Detail 双栏组件规范**（`ProjectsPage` / `ContactsPage` / `WikilinksPage`）：
  - 左栏 `248px` 独立微浅底，顶部带实时过滤搜索框，选中项为白底微阴影圆角条 + 左侧主色细条。
- **项目页（`ProjectsPage`）**：
  - `PhaseBar` 从一排灰色小按钮升级为 **可视化工程节点步进器（Stepper Pipeline）**：已完成阶段实心打勾、当前阶段高亮呼吸环、后续阶段点击触发优雅 **Popover 确认气泡**（消除 `window.confirm`）。
  - 顶部新增紧凑的 4 项关键指标微卡（总任务 / 完成率进度条 / 进行中 / 逾期）。
- **会议页（`MeetingsPage`）—— 重大体验升级**：
  - 告别「简陋单行列表 + 840px 局促弹窗」，改为 **左会议时间轴列表 + 右侧沉浸式 Markdown 纪要双栏工作台**。
  - 右侧直接宽屏编辑/分屏预览 Markdown 纪要（支持 `[[双链]]` 徽标点击直跳），底部/侧栏常驻「关联任务」卡片与「决议一键转任务」快捷输入框。
- **出差页（`TripsPage`）**：
  - 改为清晰的**行程卡片时间轴**（进行中高亮置顶，展示起止跨度天数如 `4 天`、地点图标、`[[双链]]` 胶囊），告别简陋单行表格。
- **待确认页（`PendingPage`）**：
  - 强调「无压力复核收件箱」氛围，支持卡片内展开原始导入文本对比，确认 / 忽略操作更轻盈流畅。
- **设置页（`SettingsPage`）**：
  - 改用左侧二级分类锚点（AI 与截图识别 / 标签与阶段管理 / Obsidian 导出 / 速报模板 / 历史数据导入），每块采用干净的卡片分组表单，彻底告别从上堆到下的冗长表单流。

---

## 6. Git 现状保留与分支保护方案（Stage 0 首要动作）

> [!WARNING]
> **本次勘察的重要发现**：项目目录下目前**没有 `.git` 目录**（`fatal: not a git repository`），且 [.gitignore](.gitignore) 仅包含 3 行（`node_modules/`、`dist/`、`src-tauri/target/`）。根目录下还存在构建产物 exe。

按你的要求「现状作为一个分支保留下来」，正式动手改代码前的 **Stage 0** 应按以下顺序执行（**本轮未执行，待你确认后立即运行**）：

```powershell
# 1. 备份一份真实用户数据库快照（确保重构前后数据绝对安全）
$backupDir = "$env:APPDATA\com.workhelper.app\backups"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
Copy-Item "$env:APPDATA\com.workhelper.app\workhelper.db" "$backupDir\workhelper-before-v2-$(Get-Date -Format 'yyyyMMdd-HHmmss').db"

# 2. 补充 .gitignore（避免临时文件、构建备份和超大 exe 污染仓库历史；是否忽略 *.exe 可先确认）
#    建议追加：.agent-tmp/  *.bak  *.orig  scratch_*  debug_*  tmp_*  分发/*.exe  workhelper-*.exe

# 3. 初始化 Git 并完整封存当前 Mantine v1.0 现状
git init -b main
git add .
git commit -m "chore: 封存 Mantine v1.0 + Phase 5 完整功能基线"
git tag v1.0-mantine-freeze

# 4. 创建永久保留分支，随时可切回旧版运行/对比
git branch legacy/v1-mantine

# 5. 从基线切出视觉重构分支，所有重构改动均在此分支推进
git checkout -b feat/v2-visual-redesign
```

---

## 7. 分阶段重构路线图（小步快跑、每步可验收）

每完成一个阶段均执行 `npx tsc --noEmit` + `npm test`（确保 200 个纯函数单测零回退）+ `npm run build` + `tauri dev` 视觉核验：

| 阶段 | 核心产出 | 涉及范围 | 验收标志 |
|---|---|---|---|
| **Stage 0**<br>基线封存 | 数据库备份 + `.gitignore` 完善 + Git 建仓 + `legacy/v1-mantine` 分支与标签 | 仓库根目录 | `git branch -a` 可见 `legacy/v1-mantine` 与 `feat/v2-visual-redesign` |
| **Stage 1**<br>设计系统地基 | 安装 Tailwind v4 / Radix 原语 / Phosphor Icons / Motion；建立统一 CSS Token、Inset Canvas 分组侧栏、`Ctrl+K` 命令面板、`Ctrl+N` 悬浮录入舱 | `package.json`, `src/styles/tokens.css`, `src/components/shell/*`, `src/components/QuickInput.tsx` | 启动窗口即可体验全新原生质感外壳、丝滑侧栏切换与全局命令录入 |
| **Stage 2**<br>核心高频双页 | 全新 `TaskRow`（渐进披露 + 定制勾选环）+ 右侧 `TaskDetailDrawer`（**补齐备注正文编辑**）+ `OverviewPage` + `TodayPage`（去掉重复 Alert、接入速报 Toast） | `src/components/TaskRow.tsx`, `src/components/TaskDetailDrawer.tsx`, `src/pages/OverviewPage.tsx`, `src/pages/TodayPage.tsx` | 日常最常用的两页颜值跃升，200 个 Vitest 用例全绿 |
| **Stage 3**<br>多维视图升级 | `ListPage` 紧凑筛选条 + 悬停手柄；`BoardPage` 物理感看板与插入线；`CalendarPage` 自绘 7 列月历 + **跨天出差连续色带** | `src/pages/ListPage.tsx`, `src/pages/BoardPage.tsx`, `src/pages/CalendarPage.tsx` | 拖拽手感不逊色且更清晰；日历跨天出差横条一眼直观 |
| **Stage 4**<br>脉络与收尾 | 统一 Master-Detail 双栏组件；`ProjectsPage` 阶段步进器；`MeetingsPage` **左右双栏沉浸式 Markdown 纪要台**；`Contacts`/`Trips`/`Wikilinks`/`Pending`/`Settings` 全面统一；彻底清除 `@mantine/*` 依赖与冗余样式；打包刷新 `分发\工作助手.exe` | 剩余 6 个页面 + `package.json` 清理 + 全量回归 | `npm test` + `cargo test` + `npm run tauri build` 全绿，零 Mantine 残留，零 `window.confirm` |

---

## 下一步：只需你拍板 3 个选择题即可开工

1. **UI 底层路线**：是否同意 **路线 A**（Tailwind CSS v4 + Radix 无头原语 + `@phosphor-icons/react` + Motion，彻底告别 Mantine 后台味）？
2. **全站主色板偏好**：偏好 **方案 1「石纸与深靛 Ink & Slate」**（冷静精密，延续你总览页的靛蓝 + 陶土橙），还是 **方案 2「暖砂与松烟墨 Pine & Warm Stone」**（偏纸质工程手账的温润深青墨色）？
3. **会议页与二进制忽略确认**：是否同意将会议页从弹窗升级为「左列表 + 右沉浸式 Markdown 纪要双栏工作台」？同时 Stage 0 初始化 Git 时，是否同意把根目录 `workhelper-0814.exe` 和 `分发\*.exe` 加入 `.gitignore`（保留在硬盘，不塞进 Git 历史）？
