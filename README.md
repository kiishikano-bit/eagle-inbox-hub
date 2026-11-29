# Eagle 自动吸附插件（收件箱吸附与 AI 索引）

> **项目定位**：面向 Eagle 4.0 桌面端的视觉参考库协同插件，打通「多收件箱投递 → 规范清洗 → 手动安全吸附 → 按日期归档清理 → 轻量 AI 索引导出」全流程，且**每个 Eagle 资源库拥有完全独立的配置**。

## 目录结构

```text
Eagle自动吸附插件/
├── README.md                         # 本总览文档
├── v0.1_脚本原型归档/                # 早期 Windows 计划任务 + Local HTTP API 脚本原型与设计定稿
│   ├── 00_v0.1定稿方案与架构设计.md
│   ├── eagle-inbox-sync.js
│   ├── eagle-inbox-sync.ps1
│   ├── eagle-inbox-sync.log
│   └── eagle-sync-state.json
└── v1.0/                             # 当前主力版本：Eagle 4.0 原生窗口插件
    ├── docs/
    │   └── 产品设计与使用手册.md
    └── plugin/                       # 插件本体源码（可直接在 Eagle 开发者模式加载）
        ├── manifest.json
        ├── logo.png
        ├── index.html
        ├── styles.css
        ├── core.js                   # 纯逻辑层（多库隔离配置、扫描、清洗、归档、索引）
        ├── app.js                    # Eagle 4.0 SDK 接入与 UI 交互
        └── tests/
            └── core.test.js          # Node 原生单元测试
```

## 版本演进

- **v0.1（2026-11-29 归档）**：基于 Windows 计划任务 + Eagle Local HTTP API 的定时后台原型，已从系统计划任务彻底卸载并归档至 `v0.1_脚本原型归档/`。
- **v1.0（2026-11-29 发布）**：升级为 Eagle 4.0 原生窗口插件 **`收件箱吸附与AI索引`**（ID：`a7c4e910-5b2f-4e8a-9c3d-1f6b8e2d4a91`），零系统层侵入，支持多库独立设置、多收件箱管理、投递/标签规范与 `00_投递规范.md` 一键下发、手动吸附实时进度、按日期归档查看与删除、一键导出 AI 轻索引及可选轻量内部自动化。

## 本机安装与测试命令

- **已部署路径**：`C:\Users\Admin\AppData\Roaming\Eagle\plugins\a7c4e910-5b2f-4e8a-9c3d-1f6b8e2d4a91\`
- **运行单元测试**：
  ```powershell
  node "H:\Antigravity\产品开发\Eagle自动吸附插件\v1.0\plugin\tests\core.test.js"
  ```
