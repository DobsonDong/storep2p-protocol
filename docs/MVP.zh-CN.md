# MVP — 最小可运行切片

> **一个社区、一份承诺、一条日志、一次验证。**
> 范围刻意窄到 6 周能在单个社区跑通 100 笔真实履约——同时协议字段已按 v0.2+ 的形态落库。

English: [MVP.md](MVP.md)

---

## 1. 范围

### 做（Must）

| 领域 | MVP 交付 |
|---|---|
| 身份 | 节点 DID + Ed25519 密钥对；每个动作签名 |
| 承诺 | CO 创建 / 报价 / 确认 / 锁定 |
| 状态机 | 签名事件哈希链；幂等键 + 序号拒绝重放 |
| 证据 | 证据包上传 → 文件哈希 → 哈希入日志（原文不离开节点存储） |
| 日志（VCL） | 单节点追加型 Merkle 日志 + 签名检查点 + 包含证明 + **1 个见证人** |
| 验证 | 乐观 PoF，仅 L0 / L1；挑战窗口 24 小时 |
| 结算 | 结算指令事件 → 持牌 PSP → 回执事件（不持有资金） |
| 界面 | 节点工作台（Web）+ 消费者 H5 |

### 不做（v0.3+）

- 承诺图（子承诺）——MVP 先单层
- L2 专业验证节点、L3 抽样复核
- 零知识证明（时空 / 信誉）
- 跨社区联邦、多见证人网络、日志分片、SLA 告警
- 信誉评分函数 `rep_v1`
- AI 网关 / 意图网关、商家 SaaS

### 原则

> **SPEC 里定义的字段全部落库，即使功能尚未实现。** 未实现的功能是一个空列，不是一个缺失的列——这样 v0.2 永远不需要数据迁移。

---

## 2. 架构

```
              ┌─────────────────────────────────────────────┐
  消费者 H5  ─┤  接入层：REST/JSON（后续 MCP）              │
  OPC 工作台 ─┤  身份    DID + 密钥（本地 / 托管）           │
  社区后台   ─┤  承诺    CO 校验 + 状态机                   │
              │  证据    哈希 → 对象存储；哈希 → 日志         │
              │  日志    Merkle 树 + 检查点 + 见证人          │
              │  支付    持牌 PSP（仅指令 / 回执）            │
              └──────────────────┬──────────────────────────┘
                     Postgres（CO、事件、证据哈希）
                   + 对象存储（证据原文，加密）
                   + 见证人（独立机器 / 独立账号，回签检查点）
```

### 关键技术决策

| 决策 | MVP 选择 | 理由 |
|---|---|---|
| 事件链 | `event_hash = H(canonical(event))`，`prev_event_hash` 串链；每次迁移校验 `from_state`；幂等键 + `seq` 拒绝重放 | 无需区块链即可发现篡改与乱序 |
| 日志 | 追加型 Merkle 树；每 N 分钟签名检查点；包含证明与一致性证明（各约 50 行） | 底座不能伪造，只能被抓住 |
| 见证人 | 社区运营者运行的第二个实例拉取检查点并回签；发现分叉即广播不一致证明 | 不需要共识，只需要两份签名 |
| 签名 | 先 Ed25519（Node `crypto` / libsodium）；SM2 作为可选第二栈 | MVP 零依赖 |
| 支付 | 持牌 PSP 的延迟结算 / 分账能力；协议只发**指令**与**回执**事件 | 合规红线：绝不碰资金 |
| 存储 | 开发用 SQLite，生产用 Postgres；证据原文静态加密 | 证据设计上就在日志之外 |

---

## 3. 六周计划

| 周 | 交付 | 验收 |
|---|---|---|
| W1–2 | Schema 校验 + 承诺 CRUD + 状态机 + 事件签名 + 哈希链 | 用 `examples/` 跑通一条承诺全生命周期 |
| W3 | VCL：Merkle 日志 + 检查点 + 包含证明 API + 见证人回签 | 第三方通过 API 验证“某事件在日志中” |
| W4 | 证据提交 + 挑战窗口（定时任务）+ L0/L1 验证 | 两条路径都通：24h 后自动成立、人工挑战 |
| W5 | 结算指令 + PSP 回执 + 最小工作台 / H5 | 一笔真实 ¥ 分账回执落地 |
| W6 | 100 笔真实履约演练 + 协议层指标看板（互操作、一致性证明成功率、挑战响应时长、复算一致性） | 试点验收 |

### 协议层指标（第一天就上）

- 一致性 / 互操作测试通过率
- 日志一致性证明成功率（目标 100%）
- 挑战响应时长（中位数 < 24 小时）
- 信誉复算一致性（目标 100%）
- 超出授权仍形成的有效事件数（目标 0）

---

## 4. 仓库结构

```
.
├── SPEC.md / schemas/ / examples/     # 协议（已有）
├── packages/
│   ├── core/          # 协议内核：JCS、哈希、Schema 校验、CO、事件、状态机、链、密钥
│   └── log/           # Merkle 树、检查点、证明（W3）
├── apps/
│   ├── api/           # 承诺 / 事件 / 日志 API
│   ├── witness/       # 见证人实例
│   ├── workbench/     # OPC 工作台
│   └── h5/            # 消费者 H5
└── docs/MVP.md        # 本文档
```

`packages/core` 是**零依赖 TypeScript**，运行于 Node ≥ 20（用 `node:crypto` 做 Ed25519 与 SHA-256）。SM2/SM3 作为同一 `Signer` 接口背后的可选扩展。

```bash
cd packages/core
npm test          # 运行 node:test 测试套件
npm run vectors   # 重新生成确定性测试向量
```

---

## 5. 数据模型说明（实现自由度）

规范固定的是**线上格式**；存储是实现选择。建议表：

- `commitments(co_id PK, body JSONB, created_at)`
- `events(event_id PK, co_id FK, seq, type, from_state, to_state, actor_did, timestamp, payload_hash, prev_event_hash, event_hash UNIQUE, signature JSONB)` —— `(co_id, seq)` 唯一，`idempotency_key` 唯一
- `evidence(evidence_id PK, co_id FK, sha256 UNIQUE, object_uri, privacy_level)`
- `log_entries(log_index PK, leaf_hash, co_id, event_id)` —— 追加型
- `checkpoints(tree_size PK, root_hash, signature, witness_signatures JSONB, issued_at)`

---

## 6. MVP 待定决策

| # | 问题 | 默认提案 |
|---|---|---|
| M1 | 节点私钥托管 | 托管（静态加密）+ 可导出；自托管后置 |
| M2 | DID 方法 | `did:opc` 配简单账本，或 `did:web`（零基础设施） |
| M3 | 挑战窗口分级 | MVP 统一 24 小时；v0.2 按金额分级 |
| M4 | 见证人 | 社区运营者的第二个账号；v0.2 引入独立审计方 |
| M5 | PSP | 一家持牌通道，具备延迟结算 / 分账能力 |
