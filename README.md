# WorkHelper 工作助手

面向多线并行工程设计场景的本地优先桌面工作台。基于 **Tauri 2 + React 19 + TypeScript + SQLite + Rust** 构建，采用 **Pine & Warm Stone（暖砂与松烟墨）** 视觉系统。

## 核心能力

- **三维任务模型**：按 `项目 × 阶段 × 动作类型` 组织工程任务，支持可配置阶段链与流转步进器。
- **快速录入（`Ctrl+N`）**：支持一句话、多行微信文本或截图粘贴；AI 增强解析 + Rust 规则引擎兜底，自动识别项目标签、阶段、日期、联系人、出差草稿及同项目查重提醒。
- **多维视图**：
  - **总览**：今日完成进度环、风险四格（0 项成就态）、近 8 周热力图、项目结构条与需关注清单。
  - **今日**：聚焦要事、未来一周、进行中、今日完成，一键复制「今日速报」。
  - **列表**：多维度筛选、关键字搜索（`Ctrl+F`）、手动拖拽排序与分组切换。
  - **看板**：四列状态流转（待办 / 进行中 / 阻塞中 / 近 7 天完成）、拖拽插入指示线与阻塞原因弹窗。
  - **日历**：自绘 7 列月历网格，支持跨天出差连续色带与当日日程抽屉。
- **工程脉络**：项目（阶段步进器）、联系人、会议（左右双栏沉浸式 Markdown 纪要台，支持决议一键转任务）、出差时间轴、`[[双链]]` 知识网络。
- **全局命令面板（`Ctrl+K`）**：快速检索任务、跳转视图/项目/联系人/双链、一键复制今日速报或新建任务。
- **隐私与本地优先**：
  - SQLite 为唯一真源，前端全部通过 Tauri Command 访问，不直接触碰数据库文件。
  - AI API Key 存储在系统凭据管理器（Keyring）中，不写入配置文件或数据库。
  - 可按需单向导出只读 Markdown 副本供 Obsidian 查阅。

## 技术栈

- **前端**：React 19, TypeScript (strict), Tailwind CSS v4, Radix UI, Phosphor Icons, Motion, Zustand, `@dnd-kit`, `dayjs`
- **后端**：Tauri 2, Rust, SQLx (SQLite), chrono, reqwest, keyring
- **测试**：Vitest (前端纯函数与视图契约), Cargo Test (Rust 解析/导入/迁移/导出/速报)

## 快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl+K` | 打开全局命令面板 |
| `Ctrl+N` | 打开快速录入浮层 |
| `Ctrl+F` | 聚焦列表搜索框 |
| `Ctrl+S` | 保存当前会议纪要（会议页） |
| `Ctrl+Enter` | 提交快速录入 |

## 本地开发与构建

```bash
# 安装前端依赖
npm install

# 前端类型检查
npx tsc --noEmit

# 运行前端单元测试
npm test

# 运行 Rust 后端单元测试
cargo test --manifest-path src-tauri/Cargo.toml

# 构建前端静态资源
npm run build

# 启动桌面开发环境
npm run tauri dev

# 打包桌面应用与安装包
npm run tauri build
```

## 目录结构

```text
src/
  components/    # 通用组件、命令面板、任务详情抽屉、UI 原语
  lib/           # 纯函数业务层（统计、分组、日历网格、查重、双链、速报等）
  pages/         # 12 个功能视图页面
  styles/        # 全局样式与设计 Token
  api.ts         # 前后端契约与 Tauri Command 封装
  store.ts       # Zustand 状态管理
src-tauri/
  migrations/    # SQLite 增量迁移脚本（0001..0010）
  src/           # Rust 后端模块与 fixtures 合成测试样本
```

## 说明

本仓库所有测试样本、示例项目名、示例人名、文号及路径均已替换为完全虚构的占位数据，不含任何真实个人、机构、项目或凭据信息。
