# StoreP2P · OPC 开放商业协作网络

> 一套让“商业承诺”成为**可签名、可组合、可验证、可追责**的互联网对象的开放协议。

互联网已有消息协议（SMTP）、文档协议（HTTP）、支付协议（AP2 / 支付宝 ACT / 银联框架），缺的是**商业语义层**：
谁向谁承诺了什么、拿什么证据算完成、违约谁负责、责任沿代理链追到谁。

StoreP2P 就是这一层——**履约与责任层（Fulfillment & Liability Layer）**。

---

## 五个协议原语

| 原语 | 一句话 | 解决的问题 |
|---|---|---|
| **承诺对象 CO**（Commitment Object） | 商业的最小数据包：结构化、内容寻址、签名 | 把五元组 (P,G,W,A,R) 做成机器可校验对象，+ 四附件 E 证据规格 / V 验证策略 / S 结算规则 / D 争议路径 |
| **承诺图 CG**（Commitment Graph） | 子承诺 = 带哈希指针的子节点，证据可递归引用 | 多节点协作的承诺拆解；主责不转移；可组合商业 |
| **商业透明日志 VCL**（Verifiable Commercial Log） | Merkle 日志 + 签名检查点 + 见证人联签 | 底座不能伪造、只能被抓住；信誉成为可复算的可验证计算 |
| **乐观履约证明 OPoF**（Optimistic PoF） | 默认成立、可被挑战：挑战窗口 + 欺诈证明 + 保证金 | 验证成本只在争议时发生；验证本身也是承诺 |
| **代理授权链 AMC**（Agent Mandate Chain） | 可衰减能力令牌 + 根签名 + 责任归属字段 | AI 可归责不可担责；越权动作无法形成有效签名事件 |

**一条底线**：不碰钱（结算指令交持牌机构）、不发币、不上公链；用 Merkle 证明 + 签名 + 见证人获得同等可验证性。

---

## 为什么是现在

- OPC（One Person Company，一人公司）正从概念进入产业实践：2026 年世界人工智能大会首次设置 OPC 专区。
- 2026 年智能体支付协议集体落地：AP2、x402、ACP/UCP、支付宝 ACT、中国银联《智能体支付开放协议框架》、京东 A2P2。
- 它们回答“钱怎么付、谁授权”，但不回答“事怎么算完、证据怎么验、责任怎么追”。
- 这就是 StoreP2P 的位置：**与支付、通信协议分层互补，对接而非竞争**。

---

## 仓库结构

```
.
├── README.md
├── SPEC.md                     # 协议规范（v0.1 草案）——共创的主战场
├── ROADMAP.md                  # 协议演进路线
├── GOVERNANCE.md               # 治理与决策流程
├── CONTRIBUTING.md             # 如何参与（RFC / Issue / PR）
├── CODE_OF_CONDUCT.md
├── LICENSE                     # 代码、Schema、示例：MIT
├── LICENSE-DOCS                # 规范与文档：CC BY 4.0
├── schemas/
│   ├── commitment.schema.json  # 承诺对象 JSON Schema
│   └── event.schema.json       # 状态事件 JSON Schema
├── examples/
│   ├── commitment-coffee-shop.json
│   └── events-coffee-shop.json
├── docs/
│   ├── images/                 # 协议栈、承诺图、VCL、OPoF 示意图
│   └── proposal/               # 建设提案（PDF）
└── .github/                    # Issue / PR 模板
```

---

## 如何参与共创

1. **讨论设计**：开 [Discussion](../../discussions) 或 Issue，聊聊某个原语该怎么设计。
2. **提 RFC**：用 RFC Issue 模板提出协议变更（字段、状态机、参数、算法……）。
3. **改文档**：直接 PR 修订 `SPEC.md`、补充示例、修 Schema。
4. **写实现**：参考实现、一致性测试向量、SDK 都非常欢迎。

> 参与即表示同意 [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md)，提交需带 DCO sign-off（`git commit -s`）。

---

## 当前状态

**v0.1 草案 · 开放讨论中。** 规范中标注 `【待定】` 的部分是特意留给社区的问题（见 SPEC 第 14 节“未决问题”）：

- 日志分片与跨分片一致性
- 见证人激励机制与最低配置
- 信誉评分函数 f(rep_v1) 的反共谋设计
- 挑战窗口与保证金的参数分级
- 国密（SM2/SM3）与国际密码（Ed25519/SHA-256）双栈的细节
- 与 A2A / 支付宝 ACT / 银联框架的字段映射
- 仲裁裁决与司法程序的衔接

---

## 文档

- [SPEC.md](SPEC.md) — 协议规范 v0.1（草案）
- [ROADMAP.md](ROADMAP.md) — 从 v0.1 到 v1.0 的演进
- [docs/proposal/](docs/proposal/) — 《OPC 开放商业协作网络建设提案》PDF（文档版 + 幻灯片版）

---

## License

- 代码、JSON Schema、示例数据：**MIT**（见 [LICENSE](LICENSE)）
- 协议规范与文档：**CC BY 4.0**（见 [LICENSE-DOCS](LICENSE-DOCS)）
