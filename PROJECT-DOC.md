# RTmanager 放疗患者管理系统 · 项目交接文档

> **文档版本** 1.0 · **对应应用版本** `v0.12.0`（`SCHEMA_VERSION = 2`，SW 缓存 `radiotherapy-v19`）
> **编写时间** 2026-10-08
> **适用范围** 后续开发、维护、审计与二次交接
> **线上地址** <https://kyouyama-kazusa.github.io/RTmanager/>

本文档面向**接手继续开发的其他模型或工程师**。目标：读完本文即可独立理解代码、安全地改动、并按既定流程发布，不破坏线上真实临床数据。

---

## 一、项目定位与设计哲学

### 1.1 这是什么

放疗科病房的**患者治疗进度管理工具**。核心用途是回答三个每天都在问的问题：

1. **今天谁要来治疗？**（自动排程：从开始日期 + 总次数推算每次治疗日）
2. **谁快结束了 / 谁还没开始？**（待办提醒）
3. **这个患者的流程卡在哪、副反应处理了没、随访到期没？**

### 1.2 三条不可动摇的约束

这三条决定了后面所有技术选型，**改动任何一条都需要重新评估整个架构**：

| 约束 | 原因 | 导致的设计 |
|---|---|---|
| **单文件** | 医生在手机上打开，医院网络不稳定，不允许构建步骤 | 全部 HTML/CSS/JS 塞进一个 `index.html`，无框架、无打包 |
| **离线优先** | 病房 Wi-Fi 不可靠，查房时不能转圈 | Service Worker 缓存 + localStorage，断网完全可用 |
| **数据不出设备** | 患者隐私，医院合规 | 无后端、无数据库、无账号。云端同步是**可选且端到端加密**的 |

> ⚠️ **不要引入任何构建工具（webpack/vite/TS 编译）**。这个项目的可维护性正来自"双击就能打开调试"的朴素性。引入构建链会让接手方在"改一行要跑 5 分钟"的泥潭里失去长期维护意愿。

### 1.3 明确不做的事

避免后来者"顺手加功能"破坏架构：

- ❌ 不做多用户 / 权限 / 登录（单人单机使用）
- ❌ 不做后端 API（连 AI 识别都是纯前端直连服务商）
- ❌ 不做服务端数据库
- ❌ 不引入 npm 运行时依赖（生产环境零依赖）
- ❌ 不用前端框架（React/Vue）—— 手写渲染已足够，且体积可控

---

## 二、系统整体架构

### 2.1 运行时架构

```
┌──────────────────────────────────────────────────────────────┐
│  浏览器（手机 / 平板 / 电脑）                                  │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐  │
│  │  index.html  —— 单文件应用（约 5,000 行）               │  │
│  │                                                        │  │
│  │  <style>  内联 CSS（约 250 行，含主题变量）             │  │
│  │  <body>   仅 5 个"骨架"容器 + 模板字符串渲染            │  │
│  │  <script> 全部逻辑（约 4,700 行，一个 IIFE 下的函数集）  │  │
│  └────────────────────────────────────────────────────────┘  │
│           │                            │                     │
│           ▼                            ▼                     │
│  ┌─────────────────┐          ┌─────────────────────────┐   │
│  │  localStorage   │          │  Service Worker (sw.js) │   │
│  │  唯一数据源      │          │  离线缓存 + 版本广播     │   │
│  └─────────────────┘          └─────────────────────────┘   │
└───────────┬──────────────────────────────┬──────────────────┘
            │                              │
            │ 可选：端到端加密              │ 可选：AI 识别
            ▼                              ▼
   ┌─────────────────┐          ┌──────────────────────────┐
   │ GitHub Secret   │          │ LLM 服务商               │
   │ Gist（仅密文）   │          │ (智谱/通义/Kimi/Ollama…) │
   └─────────────────┘          └──────────────────────────┘
```

**关键点：两条外部通道都是「可选、用户主动开启、可在设置里关闭」的。** 不开通时应用 100% 本地运行。

### 2.2 代码分区地图

`index.html` 的 `<script>` 内部按职责顺序排列。**修改前先定位到对应分区**，不要跨区乱塞：

| 行号区间 | 分区 | 职责 |
|---|---|---|
| 255–336 | **常量** | 枚举、版本号、阈值、内置节假日数据 |
| 337–352 | **基础工具** | `esc` / 日期计算 / `uid` / `fmtDT` |
| 353–582 | **数据读写** | `load` / `normalize` / `save` / 快照 / 备份 |
| 583–633 | **全局配置** | 治疗日、节假日、调休（含覆盖层） |
| 634–898 | **AI 识别引擎** | 服务商预设、提示词、`aiChat`、结果归一化 |
| 899–989 | **随访排期引擎** | 间隔推算、模板管理 |
| 990–1133 | **设置层（跨设备同步）** | 导出/合并/导入设置 |
| 1134–1201 | **放疗验证** | 次数解析、待验证计算 |
| 1202–1399 | **日历统计** | 每日人数统计（治疗中/开始/结束） |
| 1400–1474 | **自动排程引擎** | `computeSchedule` —— **全系统最核心函数** |
| 1475–1487 | **患者查询** | `inTreat` / `openReactions` 等纯查询 |
| 1488–1554 | **待办计算** | `buildTodo` |
| 1555–2121 | **渲染** | 框架 + 7 个页面渲染器 |
| 2122–3324 | **弹层与表单** | 所有弹层（患者/副反应/随访/中断/加照…） |
| 3325–3567 | **导出/导入/自检** | JSON/CSV 导出、合并导入、自检 |
| 3568–3896 | **操作（动作路由）** | 92 个 `data-act` 处理器 |
| 3897–3958 | **示例数据** | 演示用 |
| 3959–4186 | **事件绑定** | `bind()` —— 唯一的 click 委派入口 |
| 4187–4888 | **云同步** | 加密、GitHub API、上传/拉取、自动同步 |
| 4889–4936 | **迁移提示 / 更新提示** | `showDataNotice` / `showUpdateBar` |
| 4937–5017 | **初始化** | `init()` |

### 2.3 主要模块依赖关系

```
                    ┌──────────────┐
                    │  常量/工具    │
                    └──────┬───────┘
                           │
              ┌────────────┴────────────┐
              ▼                         ▼
      ┌──────────────┐          ┌──────────────┐
      │ 数据层        │          │ 配置层        │
      │ load/normalize│◄────────│ 节假日/治疗日  │
      │ save         │          │ 覆盖层        │
      └──────┬───────┘          └──────┬───────┘
             │                         │
             └────────┬────────────────┘
                      ▼
            ┌────────────────────┐
            │ computeSchedule ★  │  ← 排程是所有业务计算的地基
            └─────────┬──────────┘
                      │
      ┌───────────────┼───────────────┬────────────────┐
      ▼               ▼               ▼                ▼
 ┌─────────┐    ┌──────────┐    ┌──────────┐    ┌───────────┐
 │ 待办     │    │ 日历统计  │    │ 随访排期  │    │ 放疗验证   │
 │buildTodo│    │dayStat   │    │dueDateOf │    │verifyPend │
 └────┬────┘    └─────┬────┘    └─────┬────┘    └─────┬─────┘
      └───────────────┴───────────────┴───────────────┘
                      ▼
              ┌───────────────┐
              │  渲染 render  │
              └───────┬───────┘
                      ▼
              ┌───────────────┐
              │ 动作 92 个     │──► save() / saveSettings()
              └───────────────┘
                      │
                      ▼
              ┌───────────────┐
              │ 云同步（可选） │
              └───────────────┘
```

**记住这条数据流：所有业务计算都从 `computeSchedule` 出发。** 如果排程错了，待办、日历、随访基准日会全部跟着错。

---

## 三、数据模型与存储结构

### 3.1 localStorage 键清单（**绝对不可改名**）

改键名 = 老用户打开应用发现数据全没了。兼容性门禁第一条就守这个。

| 键 | 内容 | 是否进云同步 |
|---|---|---|
| `radiotherapy.v1` | **患者主数据**（`LS_KEY`） | ✅ 加密后上传 |
| `radiotherapy.snap.<YYYY-MM-DD>` | 每日快照（保留 7 份） | ❌ 仅本机 |
| `radiotherapy.backup.v<n>.<date>` | 迁移前的原始备份（保留 3 份） | ❌ 仅本机 |
| `radiotherapy.holidays` | 节假日覆盖层 | ✅ |
| `radiotherapy.makeups` | 调休上班日覆盖层 | ✅ |
| `radiotherapy.makeupWorkday` | 调休是否按工作日治疗（标量） | ✅ |
| `radiotherapy.treatDays` | 全局默认为治疗日（数组） | ✅ |
| `radiotherapy.tpls` | 随访模板覆盖层 | ✅ |
| `radiotherapy.ai` | AI 服务商配置（含 API Key） | ❌ 仅本机（**刻意不上传**） |
| `radiotherapy.sync` | 云同步配置（Token / 密码 / Gist ID） | ❌ 仅本机（**绝不能上传**） |

> 🔒 **安全铁律**：`radiotherapy.sync` 里有 GitHub Token 和同步密码，`radiotherapy.ai` 里有 API Key。
> 这两个键**永远不能**进入任何导出、快照或云同步路径。新增同步字段时必须回头检查这一点。

### 3.2 患者主数据结构

```js
{
  version: 2,                    // SCHEMA_VERSION
  updatedAt: "2026-10-08T...",   // 每次 save() 更新
  patients: [ Patient, ... ]
}
```

### 3.3 Patient 完整字段表

以下是 `normalize()` 中显式声明的全部字段（与 `test-compat.js` 契约 4 的 `must` 数组一致）。
**新增字段必须同步加进那个 `must` 数组**，否则门禁不会检查它。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `uid('p')` 生成 |
| `mrn` | string | 住院号 |
| `name` | string | 姓名 |
| `sex` | `男`/`女`/`''` | 性别 |
| `age` | string | 年龄 |
| `physician` | string | 主管医生 |
| `ward` | string | **所在病区**（可选定位信息；不参与缺失提示、不参与排程） |
| `bedNo` | string | **床号**（可选；允许 `12` 或 `12-3` 形式，排序按数值+副号） |
| `diagnosis` | string | 诊断 |
| `purpose` | enum | 根治性/术后辅助/术前新辅助/姑息性 |
| `technique` | enum | IMRT/VMAT/SBRT/3D-CRT/电子线/TOMO/其他 |
| `simDate` | `YYYY-MM-DD` | 定位日期 |
| `position` | string | 体位 |
| `totalDose` | string | 总剂量 |
| `fractions` | string | 处方次数（排程必需） |
| `dosePerFraction` | string | 单次剂量 |
| `startDate` | `YYYY-MM-DD` | **放疗开始日期**（排程起点；由旧字段 `plannedStartDate` 迁移而来） |
| `treatDays` | `number[]` | 每周治疗日（0=周日…6=周六） |
| `pauses` | `Pause[]` | 中断区间 |
| `extras` | `Extra[]` | 加照日（该日照常治疗） |
| `boostFractions` | string | 加量次数（原计划结束后追加） |
| `boostNote` | string | 加量备注 |
| `stopDate` | `YYYY-MM-DD` | 提前终止日（含当日） |
| `verifyAt` | `VerifyAt` | 疗程中验证配置 |
| `doneDates` | `string[]` | 历史遗留字段（新逻辑改用日期推算，保留仅为兼容） |
| `reactions` | `Reaction[]` | 副反应记录 |
| `followupPlans` | `Followup[]` | 随访计划（含 `TEMPLATE` 影子行，见 3.4） |
| `status` | enum | **在治**/**治疗完成**/**失访** |
| `completedAt` | ISO string | 完成时间 |
| `notes` | `Note[]` | 备注 / 交班记录 |
| `courses` | `Course[]` | **治疗疗程（手术 / 化疗 / 放疗 / 其他治疗）**，全程治疗时间轴的数据源（见 3.5） |
| ⋯ | 任意 | **其他字段由 `keepExtra` 原样保留**（见原则 2） |

**子结构：**

```js
Pause    = { id, from, to, reason }              // 中断：区间内不排治疗
Extra    = { id, date, reason }                  // 加照：该日强制治疗
VerifyAt = { fractions: "5,10", note: "", done: ["5"] }  // 第5、10次治疗时验证；done 记录已完成
Reaction = { id, site, grade, foundAt, content, plan, planAt,
             status, nextCheckAt, followups: [{id, at, content}], closedAt, readAt }
Followup = { id, baseDate, offsetN, offsetUnit, dueDate, note, done, doneAt, tplBase? }
Note     = { id, at, content }
/* 治疗疗程：kind 决定用哪些字段 */
Course   = { id, kind:'surgery'|'chemo'|'radio', title, site, date,
             startDate, endDate, regimen, radioRef, note, createdVia,
             cycles: Cycle[] }                   // 仅 kind==='chemo' 有意义
Cycle    = { id, n, startDate, endDate, note, doses: Dose[] }
Dose     = { id, date, drug, dose, unit, note }
```

### 3.4 ⚠ `baseDate === 'TEMPLATE'` 影子行陷阱

随访计划数组里有一种**不是真随访**的条目：`baseDate === 'TEMPLATE'`，用来备份"患者用了哪个模板"，便于下次套用时恢复。它永远 `done = false`。

历史上这是 BUG-01 的根因：待办计算把它当成真随访，导致**随访全做完了待办里还在提醒**。

**任何遍历 `followupPlans` 的新代码，都必须先过滤掉影子行：**

```js
// ✅ 正确
realFollowups(p)              // 已封装，直接用它
// ❌ 错误
p.followupPlans.forEach(...)  // 会读到影子行
```

### 3.5 治疗疗程 `courses[]` 与放疗唯一真相

一个患者可先后/同时接受多种治疗（手术、化疗、放疗、**其他治疗**），统一挂在 `p.courses[]` 下，用 `kind` 区分。

**`kind` 是四值枚举**：`surgery` / `chemo` / `radio` / `other`。
`other`（v0.13.4 新增）承载**靶向、免疫、内分泌、介入、中医中药、支持治疗**等
放疗科病程里常见、但既非手术也非放化疗的治疗，名称由 `title` 自由填写。

> **★ 新增 `kind` 必须同时改三张表**：`COURSE_KINDS`、`COURSE_KIND_LABELS`、`COURSE_KIND_CHIPS`。
> `normalize` 里有一句
> ```js
> kind: COURSE_KINDS.indexOf(c.kind) >= 0 ? c.kind : 'chemo'
> ```
> 不在枚举里的 `kind` 会被**静默改写成「化疗」** —— 数据就此污染，且用户看不出问题。
> 这是本项目最容易踩、后果最隐蔽的坑，I1/I2 两条断言专门盯它。

**`other` 与 `chemo` 数据形状完全同构**（`cycles → doses`），因此共用一套录入与展示逻辑：

- 两者都由 `COURSE_KINDS_CYCLIC = ['chemo', 'other']` 判定，而不是散落的 `=== 'chemo'`；
  时间轴聚合、`courseSummaryHtml`、`tlsActRow` 的「＋周期」、周期/用药事件级按钮，全部读这张表。
- 循环行的措辞沿用各类别既有说法：化疗叫「给药」，其他治疗叫「用药」（`wtxt` / `wl` 分支）。
  刻意**不统一**：化疗的「给药」是既有界面文案，改它会牵动一批渲染层断言，属无收益的连带改动。

**最关键的设计约束：放疗疗程绝不回填排程数据。**

放疗已有完整的排程逻辑（`startDate` + `fractions` + `pauses` + `extras` + `boostFractions` + `stopDate`），
`computeSchedule(p)` 是它的**唯一真相**。因此放疗疗程只用 `radioRef: true` 标记，
**不复制任何排程字段**；全程时间轴里的放疗事件全部由 `computeSchedule(p)` 现场派生：

```js
// ✅ 正确：放疗事件从排程派生
computeSchedule(p).forEach(x => out.push({ date: x.date, kind: 'radio', ... }))
// ❌ 错误：在 course 里再存一份放疗排程 —— 会与顶层字段打架（第二真相）
```

`treatmentTimeline(p)` 三路聚合（手术节点 / 化疗与其他治疗的周期+用药 / 放疗逐次），
**纯放疗的老患者 `courses` 为空时也会自动合成放疗事件**，因此老数据零迁移即可看到时间轴。

#### 其他治疗的 AI 提取通道 `otherTreatments`（v0.13.4）

自动导入（AI）与手动录入都能增添其他治疗。AI 侧走一条**独立于 `AI_FIELDS` 的通道**：

```js
AI_FIELDS = [ ...15 个扁平单值字段... ]        // 不动
o.otherTreatments = normalizeAiOtherList(r.otherTreatments)   // 独立搬运
```

> **★ 为什么不把 `otherTreatments` 塞进 `AI_FIELDS`**：`AI_FIELDS` 是「每项一个字符串」的
> 扁平表，`aiRowEmpty` / `aiMissingOf` / `sheetValues` 三处都建立在这个单值假设上；
> 塞一个数组进去会让它们全部失效。且 `test-ai.js` 对 `AI_FIELDS.length === 15` 有硬编码断言。
> I15 / test-ai 第 13 组把这条边界钉死。

链路：

1. `defaultAiPrompt()` 增加 `otherTreatments` 提取说明（含目标结构、近义字段容忍、
   无则输出 `[]`）；
   > **★ v0.21.0 口径反转**：旧提示词写「不要把手术、化疗写进 otherTreatments」，
   > 结果手术与内分泌治疗常被整条漏掉。现在要求**手术（`kind:"surgery"`）、化疗
   > （`kind:"chemo"`）、靶向/免疫/内分泌/介入/中医/支持治疗（`kind:"other"`）全部提取**，
   > 只有**放疗**仍排除（放疗排程另有主字段，避免重复）。`aiCourseKindOf()` 负责把
   > 模型给的 `kind`（surgery/手术/chemo/化疗…）归一，缺失或未知时按名称正则兜底
   > （含「切除术/根治术」判手术、「化疗」判化疗）；`kind:"radio"` 被显式挡回 `other`，
   > 绝不生成 radio 疗程。手术落成**单日期节点**（`date` + `cycles: []`），
   > 时间轴首行即可见。
2. `normalizeAiOtherList(raw)` 把模型输出规整成 `courses[kind=other]` 直接可吃的形状：
   容忍 `title`/`name`/`type` 与 `cycles`/`courses` 等近义字段名、
   把单次用药从 cycle 级就地合成 `doses`、日期统一成 ISO、数值清洗，
   完全空的条目丢弃（宁缺勿错）；
3. 复核界面（`openAiReview`）为每位患者渲染一个「其他治疗」文本框，
   支持两种写法（`parseAiOtherText`）：
   - **简写按行**：`名称 | 开始日期 | 结束日期 | 备注`
   - **JSON 数组**：完整结构，含逐次用药
   文本框内容经 `aiOtherTextOf` 生成，可往返不丢；
4. `commitAiDraft()` 落库前再解析一次；格式非法时**明确报错并保留原文**，
   绝不静默清空用户手填的内容。合法时把结果作为 `courses` 交给 `normalize` 统一兜底，
   并标 `createdVia: 'ai'` 以便追溯来源。

**化疗首版为手动逐周期录入**；`Course` 里预留了 `intervalDays` / `planCycles` / `createdVia` 等字段占位，
日后若要做自动排程可无痛升级（届时**必须升 `SCHEMA_VERSION`**）。

#### 时间轴渲染：管理区承载操作 + 一条只读流水 + 放疗自动分段（v0.14.0，v0.14.2 拆卡）

v0.14.0：一张「全程治疗时间轴」卡内分**两段，职责严格分离**。
v0.14.2：这两段**拆成两张独立的卡**（见下文 v0.14.2 小节），下表描述的两段职责划分不变。

| 区域 | 函数 | 职责 | 按钮 |
|---|---|---|---|
| 上方「治疗管理与概况」 | `courseSummaryHtml(p)`（由 `courseManageCard(p)` 包卡） | **唯一操作入口**：录入 / 编辑 / 删除 / 改日期 | 全部管理按钮 + ＋疗程 |
| 下方「全程治疗时间轴」 | `timelineHtml(p)` 事件流 | **纯浏览**：只看 | 仅折叠展开 + 正倒序 |

> **★ 分工是硬约束，不是风格偏好**（v0.14.0）。用户明确要求「把给药、编辑周期、删除等
> 也调整到上方概览区域，下方的时间轴仅用于浏览」。时间轴事件流里**不得**出现任何
> `cycle-add / cycle-edit / cycle-del / dose-add / dose-edit / dose-del / course-edit /
> course-del` 按钮。D2 与 J1 两条断言把这条约束钉死（J1 用「切掉管理区后扫剩余部分」的方式，
> 因为 `timelineHtml()` 返回的卡片**本身就包含**管理区，直接整串扫会误报）。

时间轴**不是**按疗程分块渲染的，而是**按日期全局排序的一条流水**。这一点是硬约束：

> 若按疗程分组，放疗事件全进「放疗组」、化疗事件全进「化疗组」，两者永不交错，
> 「放疗中间掺杂化疗要把放疗分开」这条需求在结构上根本无法成立（组内自始至终只有放疗）。

渲染流程（`timelineHtml(p)`）：

1. **卡片头**：「共 N 项」+ 正/倒序切换 + 「＋ 疗程」（`course-add` 是页面级动作，允许留在头部）；
2. **顶部管理区** `courseSummaryHtml(p)`：四类各成一区（放疗 / 化疗 / 其他治疗 / 手术），
   放疗一行（全局唯一，口径与「治疗进度」一致：`已完成 doneCount/plannedCount 次` + 起止日期），
   化疗与其他治疗逐疗程一行（`cycleManageRow(c, fallbackName)`，可展开周期明细），
   手术逐疗程一行（`surgeryManageRow(c)`：术式 + 日期 + 改日期 / 删除）；
   无该类治疗则整行隐藏，四类全无输出 `tls-empty` 空态；
3. `treatmentTimeline(p)` 给出全局升序事件流；
4. `radioSegments(ev)` 在这条**全局序列**上把连续放疗事件切成段（遇到任何非放疗事件即断开），
   返回 `[{from, to, count, events}]`；
5. 把事件压成「渲染令牌」：放疗段 → 一条 `seg` 令牌；其余事件 → 各一条 `ev` 令牌；
   **注意：管理区不再是令牌**（v0.14.0 起它在第 2 步就输出完毕，不参与日期排序）；
6. 倒序时**整体反转令牌序列**（而非先反转事件），保证段头始终跟着自己的段，不会跑到段尾。
   管理区在令牌序列**之外**，因此倒序**不会**把它卷到时间轴末尾 —— 它恒定在顶部（J7 覆盖）。

要点：

- **放疗段头默认折叠**，只显示「日期段 · N 次 · 已完成 M 次」，点「▸ 展开逐次」才逐条渲染；
  折叠键为 `r<from>_<to>_<count>`。
- **化疗给药子行默认收起**，折叠键为周期 `cycleId`。子行仅用于浏览；编辑与删除在管理区。
  其他治疗同构（文案为「用药」而非「给药」）。
- **管理区周期明细默认收起**，折叠键为 `mg<courseId>`（**带 `mg` 前缀**，与时间轴的
  `r…` / `cy…` 键天然不冲突）。展开后逐周期列出，每周期右侧挂「＋给药 / 编辑周期 / 删除」，
  其下再列给药明细，每条右侧挂「编辑 / 删除」。
- **老患者零迁移**：`courses` 为空时放疗事件自动归为一段并折叠。
- 折叠状态存在内存态 `view.tlOpen`，**不持久化**（刷新即恢复默认折叠）。
  管理区与时间轴**共用**这一个对象，靠键前缀隔离（J6 覆盖）。

> **★ 管理区必须用 `tls-` class 前缀**（v0.13.3 起，v0.14.0 扩展）。`test-course.js` 的 G 组对
> `/class="tl-item chemo"/g` 这类正则做**精确计数**断言，而 `match()` 是子串匹配 ——
> 管理区只要蹭到 `tl-item` / `timeline-fold` 片段就会把计数顶高、让 G0/G2/G3 集体误红。
> `tls-`（timeline summary）与 `tl-` 无公共 token。H2 / I7 / J10 三条断言把这条约束钉死，
> J11 另用 **`tl-item` 裸子串计数**兜底 —— 因为 G 组的 `class="tl-item…` 正则只认 class 首位，
> 有人写成 `class="tls-cyc tl-item chemo"` 时它会漏报（这个盲区是实测发现的）。

> **★ 无事件疗程的录入入口不能丢**（v0.13.3 起，v0.14.0 迁移）。化疗疗程刚建好、还没排周期时
> 没有任何事件，此时「＋周期」由**管理区**产出（管理区无条件列出全部疗程）；
> 时间轴走空态分支只给文案，不再重复给按钮（管理区已是唯一入口）。J8 覆盖。

> **★ 管理区的 key 必须带 `mg` 前缀**（v0.14.0）。管理区周期明细与时间轴周期展开
> 共用 `view.tlOpen`，若管理区直接拿 `courseId` 当键，就会和时间轴上以 `cycleId` 为键的
> 展开状态相互干扰（实测：去掉前缀后，展开管理区会让时间轴的周期也「被动展开」，
> 直接顶红 I9/I10 的措辞断言）。

> **★ 每个按钮都必须自带定位参数**（v0.14.0 强化）。管理区行可能在不同语境下渲染
> （详情页、倒序、折叠态），**绝不能依赖 `view.pid` 兜底**：`cycle-*` 要带 `data-id` + `data-n`，
> `dose-*` 还要带 `data-dose`，`course-*` 要带 `data-id`。J4 逐个 action 遍历校验。

> **★ `kind` 权重顺序不可随意调整**（v0.13.4）。`treatmentTimeline` 的
> `KIND_W = { surgery:0, chemo:1, other:2, radio:3 }` 中 **radio 必须恒为最大**：
> `radioSegments` 只对连续 radio 事件切段，一旦有别的类别插到 radio 之后，
> 「放疗被非放疗事件打断」的语义与 G 组的精确计数断言都会漂移。`other` 放在
> chemo 与 radio 之间（同日「先化疗、后其他治疗、再放疗」符合临床叙述习惯）。
> I5 断言把这条约束钉死。
>
> **★ 无周期但有日期的疗程必须在时间轴可见**（v0.13.4）。AI 常只识别出「X 月 X 日起
> 用某药」，或用户用简写只填了起止日期 —— 此时 `cycles` 为空。若不为这类疗程补一条
> 以 `c.date` 为日期的节点，它在时间轴上**完全不可见**，用户会认为「明明录了却没显示」。
> `treatmentTimeline` 里对 `COURSE_KINDS_CYCLIC` 类别做了这个补位（I6 覆盖）。

> **★ 给药 / 用药的措辞差异是刻意保留的**（v0.13.4 起，v0.14.0 延续）。
> 化疗叫「给药」、其他治疗叫「用药」，由 `kind` 分支决定。曾尝试统一为「用药」，
> 结果 D 组与 G3 的既有文案断言集体变红 —— 属于零收益的连带改动，已回滚。
> I10 / J5 反向锁死这个差异。

#### 放疗「备注」按需补建疗程记录（v0.14.0）

放疗的唯一真相在**顶层排程**（`startDate` / `fractions` / `treatDays` / `pauses`），
`courses` 里那条 `kind:'radio'` 记录**可能压根不存在**（老患者尤其如此）。
但管理区需要给「备注」一个落点，所以 `radio-note` 处理器做了兜底：

```js
'radio-note': function (el) {
  var p = getPatient(view.pid); if (!p) return;
  var c = el.dataset.id ? findCourse(view.pid, el.dataset.id) : null;
  if (!c) {
    c = { id: uid('co'), kind: 'radio', title: '放疗', date: '', note: '', createdVia: 'manual' };
    p.courses = p.courses || []; p.courses.push(c); save();
  }
  sheetCourse(p, c);
},
```

即：**首次点「备注」时按需创建 radio 疗程**，之后再点就编辑同一条（不会越点越多）。
按钮的 `data-id` 在无记录时为空串，处理器的 `findCourse` 找不到即触发补建 ——
J9 断言锁住「无 radio 疗程时 data-id 为空」这个前置条件。

放疗**不提供**「删除」按钮：删掉那条 record 并不能停止排程（排程由顶层字段驱动），
反而会让用户误以为治疗被取消了。要停疗请用「治疗进度」区的提前终止 / 中断功能。
H11 断言把「放疗行只有备注、没有 course-del」钉死。

#### 页面可读性优化：尾部入卡 + 计数分口径 + 枚举容错（v0.14.1）

用户反馈「患者详情页可读性有点差」。**先测量、再动手**：用 DOM 桩把 `renderPatientPage()`
渲染成静态快照，按 `.card` 切分统计，得到客观结论（而不是凭印象）：

| 序 | 卡片 | 字节 | 按钮 | 问题 |
|---|---|---|---|---|
| 1 | 患者基本信息（hero） | 795 | 0 | 6 行 kv，无标题 |
| 2 | 全程治疗时间轴 | 4,908 | **19** | 管理区 + 事件流水混在一卡 |
| 3 | 治疗进度 + 日历 | 6,366 | 8 | 全页最大，却排第 3 |
| 4 | 副反应追踪 | 1,044 | 5 | |
| 5 | 随访管理 | 1,556 | 9 | |
| — | 备注 / 交班记录 | — | 2 | ★ **裸元素，不在 card 内** |
| — | 底部状态按钮 | — | 4 | ★ **裸元素，不在 card 内** |

本轮只做**零断言破坏**的部分（拆分时间轴卡、调整卡片顺序留待后续，因为那会再打断约 20 条断言）：

**① 时间轴瘦身（C 组）**

- 放疗段头计数文案 `已完成 M 次` → **`本段已完成 M/K 次`**。
  原因：管理区放疗行是「已完成 x/**N** 次」（**全疗程**口径），段头是「本段」口径，
  两处都写「已完成 x 次」会被读成**重复**。实测同一患者管理区显示 `已完成 6/10 次`、
  两个段头各显示 `已完成 3 次` —— 数字明明不同，文案却看不出差别。
- 尾部提示从 40 字压到 24 字，并**删掉**与「治疗进度」卡重复的放疗推算说明。

**② 尾部入卡（D 组）**

- 「备注 / 交班记录」与「患者状态」各自用 `.card` 包裹，条数改为 chip 呈现。
- 「删除该患者」**单独成行**（原与「编辑 / 完成 / 失访」同排，红色按钮紧邻常规按钮易误触）。

**③ 枚举容错（E 组，真 bug 修复）**

`normalize()` 原先对 `purpose` / `technique`（v0.17.0 前还有 `planStatus`，该字段已整体移除）做**严格枚举**，
不在候选表内的一律清空成 `''`：

```js
purpose: PURPOSES.indexOf(p.purpose) >= 0 ? p.purpose : '',   // ← 旧代码
```

> **坑**：这不是「渲染问题」，是**数据静默丢失**。一份手写或外部生成的 JSON 只要把放疗目的
> 写成「根治性放疗」（而不是枚举里的「根治性」），导入后这一格**永久变成空白，不报错、不提示**。
> 而 AI 通道走的是 `matchEnum()`，它有别名表 + 子串兜底，同样的值能救回来 ——
> 「同值不同命」本身就是缺陷。
> `normalize()` 是**每次开机、每次导入、每次快照恢复**的唯一数据关口（`line 510 / 4284 / 4684 / 4699 / 5666`），
> 所以命中面远比想象的广。

修复：三格统一改为 `matchEnum(p.<field>, <ENUM>, '<field>')`。
`matchEnum` 的顺序是「精确匹配 → `AI_ENUM_ALIAS` 别名表（长键优先）→ 子串兜底 → 返回空」，
**完全无法识别的脏值仍然清空**（容错 ≠ 放行脏数据）。

| 输入 | 修复前 | 修复后 |
|---|---|---|
| `根治性放疗` | `''`（静默丢失） | `根治性` |
| `术后辅助放疗` | `''` | `术后辅助` |
| `新辅助` | `''` | `术前新辅助` |
| `容积旋转调强放疗` | `''` | `VMAT` |
| `已批准` | `''` | `已通过` |
| `完全看不懂的东西` | `''` | `''`（仍清空） |

K1–K5 覆盖以上全部行为，并**双向**断言：既拦「过严」（注入 5：改回严格枚举 → 6 项红），
也拦「过宽」（注入 6b：让 `matchEnum` 放行脏值 → 2 项红）。

#### 添加 / 编辑患者表单：语义分节 + 低频字段折叠（v0.15.0）

「添加患者」是**新用户见到的第一个界面**，旧版却是 10 个字段一路平铺（4,042 字符、无分组），
手机上一屏看不到「排程与剂量」——而那是决定治疗日历能否生成的关键字段。

v0.15.0 按**录入顺序的语义**分 4 节，用原生 `<details>` 折叠：

| 节 | 字段 | 默认 |
|---|---|---|
| 基本信息 | 姓名* / 住院号 / 性别 / 年龄 | 展开 |
| 诊断与方案 | 诊断 / 目的 / 技术 / 主管医生 | 展开 |
| 排程与剂量 | 处方剂量（总剂量·总次数·单次） / 定位日期 / 开始日期* / 体位 | 展开 |
| 放疗验证 | 验证次数 / 验证内容（低频高级项） | **折叠** |

```js
function formGroup(label, inner, opts) {
  var o = opts || {};
  return '<details class="fg"' + (o.open === false ? '' : ' open') + '>' +
    '<summary>' + esc(label) +
    (o.chip ? '<span class="chip sm">' + esc(o.chip) + '</span>' : '') +
    '</summary><div class="fg-body">' + inner + '</div></details>';
}
```

> **★ 分组只改「呈现」，所有 input 的 `name` 属性一字未动。**
> `sheetValues()` 是按 `name` 收集的，改 `name` 会同时打断既有断言与历史数据。
> 16b 断言逐个核对 17 个 name「不缺不多」。

> **★ 折叠用 `<details>` 而不是自己写 JS 开关**：原生、零 JS、离线优先（本项目硬约束）、
> 键盘可达。而且**折叠态不影响提交** —— 收起时子元素仍在 DOM 里，`querySelectorAll('#sheetBody [name]')` 照样取得到。
> 若改用「折叠时把 DOM 摘掉」的写法，就必须同步改 `sheetValues()`，风险大得多。

> **★ 类名前缀隔离（同 v0.13.3 的 `tls-` 教训）**：新类名一律 `fg-` / `fg-body`，
> **不得复用 `field` 或 `tl-` 前缀** —— 后者被 `test-course.js` G 组做精确计数。

| 断言 | 覆盖 |
|---|---|
| **test-buttons.js 第 16 组（26 项）** | 4 节结构与顺序；前三节展开、第四节折叠；17 个 name 不缺不多；`details` 恰好 4 个；新增/编辑 verifyAt 一致性；done 保留语义；非法输入仍被拦 |

全量 **1,772 项 / 0 失败**。三处故障注入（F1/F2/F3）失败集互不重叠，全部退出码 1。

#### 放疗验证配置：新增患者时被静默丢弃（v0.15.0 修复）

`sheetPatient()` 的**两个分支不对称**：

```js
if (isNew) {
  state.patients.push(normalize({ patients: [Object.assign({}, v, { treatDays: …, pauses: … })] }).patients[0]);
  // ↑ v 里有 verifyFractions / verifyNote，但**没有**把它们组装成 p.verifyAt
} else {
  p.verifyAt = { fractions: vf.trim(), note: …, done: … };   // ← 只有编辑分支写了
}
```

后果：**「添加患者」时填的验证次数永久消失**，而**完全相同的输入**在「编辑患者信息」里却生效。
`hasVerify(p)` 对这类患者恒为 `false`，「放疗验证」功能对他们**完全失效**，
且不报错、不提示 —— 又一处「同值不同命」的静默数据丢失（与 v0.14.1 修的枚举清空是同族缺陷）。

修复：抽出 `buildVerifyAt(oldDone)`，**两个分支走同一套构造**，`done` 只保留仍然有效的次数。

| 输入 | 修复前（新增） | 修复后（新增） |
|---|---|---|
| `verifyFractions: '10,20'` | `verifyAt = { fractions:'', note:'', done:[] }` | `{ fractions:'10,20', note:'复位+CBCT', done:[] }` |
| `hasVerify(p)` | `false` | `true` |

16d / 16e 是**一对对照断言**：16d 锁新增分支必须落库，16e 锁编辑分支行为不变（含 done 的保留/清理语义）。

#### ★★ 测试基础设施坑：`eval` 的局部绑定无法用 `global.x` 覆盖（v0.15.0）

写 16g「非法验证输入要被拦下并弹提示」时，我照惯例在测试头部放了：

```js
const origToast = global.toast;
global.toast = function (m) { toastMsgs.push(String(m)); };   // ← 无效！
```

**它一直是无效的。** `eval(js)` 在**函数作用域**内执行时，源码里的 `function toast(){}`
创建的是 **eval 局部绑定**，根本不挂到 `global` 上；`global.toast` 是另一个对象。
断言读 `toastMsgs` 永远拿到空数组。

> ★ 这类错误最危险的地方是：**把 `ok(...)` 反过来写（断言「不该有 toast」）就会静默通过**。
> 只有需要「断言某提示确实出现了」时才暴露。

修复：在 `toast()` 里显式向 `globalThis.__rtToastSink` 转发一次（生产环境该 sink 不存在，
多一个 `typeof` 判断，无副作用），测试设置该 sink 即可拿到全部提示文案。

```js
function toast(msg) {
  try { if (typeof globalThis !== 'undefined' && typeof globalThis.__rtToastSink === 'function') globalThis.__rtToastSink(msg); } catch (e) { }
  …
}
```

---

#### 详情页卡片布局：管理区独立成卡 + 高频内容前置（v0.14.2）

v0.14.1 暂缓的 A/B 两组在本轮落地。核心变化是**详情页从「5 张卡 + 2 处裸元素」变成 8 张职责清晰的卡**。

**① 管理区独立成卡（A 组）**

v0.14.0 起，操作按钮被上移到「治疗管理与概况」区，但**该区仍嵌在 `timelineHtml()` 的返回值里**
（末尾 `+ courseSummaryHtml(p)`）。v0.14.2 把它彻底摘出来：

```js
/* 卡片顺序（renderPatientPage()）—— N3 断言锁定 */
h += patientProgressCards(p, tot, dn, accDose, end, sched, missY);  // 治疗进度 + 日历
h += courseManageCard(p);                                            // 治疗管理与概况（全部操作入口）
h += timelineHtml(p);                                                // 全程治疗时间轴（纯浏览）
```

```js
function courseManageCard(p) {
  return '<div class="card"><div class="section-title">治疗管理与概况' +
    '<span style="display:flex;gap:6px;align-items:center">' +
    '<button class="btn sm addbtn" data-act="course-add">＋ 疗程</button>' +
    '</span></div>' + courseSummaryHtml(p) + '</div>';
}
```

> ★ **这个拆分的真正收益在测试层**：v0.14.0/1 想断言「时间轴卡里没有管理按钮」，
> 只能把 `timelineHtml()` 的返回值**切掉** `courseSummaryHtml(p)` 那一段再扫。
> 切子串依赖渲染顺序，属于「用测试逻辑去补代码结构的洞」。
> 拆开之后，时间轴的返回值里**根本不含管理区代码**，只读性是**结构性成立**的 ——
> 断言也从「切完再扫」简化成「直接扫，必须为空」（D2 / J1 / N2）。

**② 卡片顺序（B 组）**

| # | 卡片 | 排序理由 |
|---|---|---|
| 1 | 患者基本信息（hero） | 身份 |
| 2 | **治疗进度 + 个人日历 + 中断标记 + 图例** | 护士每天第一眼看的内容 |
| 3 | **治疗管理与概况** | 全部操作入口，须在浏览之前 |
| 4 | 全程治疗时间轴 | 纯浏览 |
| 5 | 副反应追踪 / 6 随访管理 / 7 备注 / 8 患者状态 | 临床记录与文书 |

「治疗进度」与「个人日历」由同一个 `patientProgressCards()` 渲染（日历嵌在进度卡内），
所以 B 组是**抽函数**而不是在 `renderPatientPage()` 里挪两行 —— 这样「成对移动」在代码层面就成立了。

> ★ 拆函数时踩的坑：形参 `end`（疗程结束日）与函数体内原有的 `var end`（月末日）**撞名**，
> 抽出来后会静默遮蔽。已改名 `endP` 并删除未使用的 `mTreat`。
> **从大函数抽子函数，第一件事是过一遍形参名与局部名。**

**③ 时间轴空态文案与卡片顺序是绑定的**

时间轴空态写「以下疗程尚无事件，可回**上方**『治疗管理与概况』继续录入」。
这句话只有管理区卡**在上方**才成立 —— 这也是 J7 / N3 把顺序钉死的原因：
一旦两张卡换位，文案就从「指路」变成「指反」。

| 断言 | 覆盖 |
|---|---|
| **N 组（30 项）** | 卡片拆分、时间轴结构性只读、全页卡序（正序/倒序）、折叠键跨卡隔离、空态引导卡位置 |
| D2 / H8–H11 / H13 / I8–I10 / J1 / J6 / J8 | 重写为「分别断言两张卡」；J7 升级为页面级 `indexOf` 比较 |
| 其余 18 套 | 零改动 |

全量 **1,746 项 / 0 失败**。四门故障注入（A1 / A2 / B1 / B2）失败集互不重叠，全部退出码 1。

#### 底部 chrome 的显隐：`syncChrome()` 单一维护点（v0.13.2）

顶部「返回 / 数据」按钮与**底部标签栏**的显隐，**只由 `syncChrome()` 一处维护**：

```js
function syncChrome() {
  var isTab = (view.page !== 'patient' && view.page !== 'settings');
  $('btnBack').hidden = isTab;
  $('btnData').hidden = !isTab;
  $('tabbar').hidden = !isTab;
}
```

`render()` 在分派页面的**早退之前**先调用它；`renderPatientPage()` / `renderSettingsPage()`
**不再各自写** `tabbar.hidden`。这样只要 `syncChrome()` 跑一次，chrome 就必然与 `view.page` 一致，
不存在"某个分支漏恢复"的可能。

**`pageshow` 钩子**：移动端 PWA 点刷新后，页面可能**从 bfcache / 冻结态恢复**——
DOM 原样还原但 **JS 不重跑**。此时若不补一次同步，停在详情页时的「标签栏隐藏」会被原样还原
且再无代码修复。故在 `bindAutoSync()` 里注册：

```js
onWin('pageshow', function () { syncChrome(); });   // 幂等，普通加载也会走，无害
```

`init()` 另外显式复位 `view.page='tab'`（保留 `view.tab`），确保冷启动路径确定。

> ⚠ 相关红线：**本应用所有按钮依赖 document 冒泡委托，任何按钮都不得加
> `onclick="event.stopPropagation()"`**，否则该按钮点击会静默失效。
> `test-buttons.js` 有静态断言盯死此点。详见 `DECISIONS.md` §五之五。

### 3.6 覆盖层模式（节假日 / 调休 / 模板）
内置数据（`BUILTIN_HOLIDAYS` 等）与用户自定义**分离存储**，用户的自定义存在独立覆盖层里：

```js
// 覆盖层语义
{ "2026-10-09": "院庆" }   // 新增或覆盖该日
{ "2025-01-01": null }     // null = 删除内置项
```

合并（`mergeLayer(base, ov)`）：先铺内置层，再叠覆盖层，`null` 执行删除。

**为什么要分层？** 这样升级应用时更新内置数据不会冲掉用户的增删。用户删了某个内置节日，下次内置数据升级也不会"复活"它。

---

## 四、核心业务流程

### 4.1 自动排程（`computeSchedule`）—— 全系统地基

**输入**：患者的 `startDate`、`fractions`、`boostFractions`、`stopDate`、`treatDays`、`pauses`、`extras`，加上全局的 `holidays()` / `makeups()` / `makeupAsWorkday()`。

**输出**：`[{ date, fraction, done, extra, reason, boost }, ...]`

**算法**：从 `startDate` 起逐日推进，跳过不该治疗的日子，直到排满 `fractions + boostFractions` 次。

某一天要治疗，当且仅当：

```
(baseOk || isExtra) && !blocked
```

其中：

```
baseOk   = 该日星期在 treatDays 内
           OR (启用调休上班日 AND 该日是调休 AND 患者按整周工作日治疗)
isExtra  = 该日在 extras 里（加照）
blocked  = 处于 pauses 中断区间内
           OR (是节假日 AND 不是调休 AND 不是加照)

停止条件 = 已排满总次数 OR 超过 stopDate OR guard 超过 5000 次（防死循环）
```

**四条优先级规则**（容易搞错，务必记住）：

| 冲突情形 | 结果 |
|---|---|
| 同一日既是节假日又是调休 | **按工作日治疗**（调休优先） |
| 同一日既是节假日又是加照 | **照常治疗**（加照优先） |
| 处于中断区间 | **不治疗**（中断优先，即使它是治疗日） |
| `stopDate` 之后 | 不再安排任何治疗 |

**`done` 是推算的，不是手工标记的**：

```js
done = (该次计划日期 <= 今天)
```

这是重要的简化：医生不需要每次治疗完点一下"完成"。当天实际没做（机器故障等），通过**录一次中断**来修正，而不是逐次改标记。

**`fullWeek` 判断**：只有患者的 `treatDays` 包含完整周一~周五时，才受国家调休影响。周一三五这样的自定义节奏不享受调休加班（因为调休的逻辑是"这周整体加班"，自定义节奏不适用）。

### 4.2 派生指标（都从 `computeSchedule` 算）

| 函数 | 含义 |
|---|---|
| `scheduleEnd(p)` | 最后一次治疗日 |
| `plannedCount(p)` | 计划总次数（实际排出的） |
| `doneCount(p)` | 已完成次数（日期已过去的） |
| `remainCount(p)` | 剩余 = `plannedCount - doneCount` |
| `accumulatedDose(p)` | 累积剂量 = `doneCount × dosePerFraction` |
| `stoppedShortOf(p)` | 提前终止少做了几次 |
| `treatmentEndOf(p)` | 治疗结束日（随访基准） |

> ⚡ **性能注意**：`computeSchedule` 每次都完整重算（最多循环 5000 次）。
> 现有代码在调用密集处会缓存局部结果（如 `buildTodo` 里存 `var sched = computeSchedule(p)`）。
> **新增代码不要在一个循环里反复调用它。**

### 4.3 待办生成（`buildTodo`）

**范围**（2026-10-07 用户明确收窄）：只提醒在治患者的**三类疗程节点**，加上始终保留的副反应与随访。

| 触发 | 条件 |
|---|---|
| **未开始**（待排程） | 缺 `startDate` 或 `fractions`（v0.17.0 起**只**看这两项，不再看流程状态） |
| **还未开始** | 首个治疗日 > 今天 |
| **即将结束** | `0 < remainCount <= 5`（`TODO_NEAR_END_LEFT`） |
| **验证** | 到验证提醒点（见 4.5） |
| **副反应待处理** | 有 `status === '未处理'` 的副反应 |
| **复查到期** | `nextCheckAt <= 今天` |
| **随访到期** | 有未完成且 `dueDate <= 今天` 的真随访 |

**已移除的触发**（不要加回来）：`今日应治疗`、`流程：xxx`、`疗程已结束`、`已提前终止`。
理由：这些在在治页和详情页已经可见，塞进待办只会**淹没真正要处理的事**。

### 4.4 随访排期

**模型**：随访以「基准日期 + 间隔」表达，到期日**自动推算**，而非手工填日期。

```
dueDate = 基准日 + offsetN × offsetUnit
```

- `offsetUnit`：`d`(天) / `w`(周) / `m`(月) / `y`(年)
- `m` 用**自然月**推算：1/31 + 1月 → 2/28，符合临床"一个月后复查"习惯
- 基准日默认取治疗结束日（`followupTplBase`）

**模板**：内置 6 套（标准/密集/长期/乳腺癌/肺癌/前列腺癌），可被用户覆盖层修改。套用模板 = 把模板条目展开成 `followupPlans`，同时写一条 `TEMPLATE` 影子行备份来源。

### 4.5 放疗验证

**用户需求**：「有些患者会在放疗中间做验证，要能设置在第几次治疗时验证，留空表示不验证，然后在待办里提醒。」

- `verifyAt.fractions` 存**原始输入串**（如 `"5,10"` 或 `"5、10"`），保留用户写法
- 解析走 `parseVerifyNums()`：支持逗号/全角逗号/顿号/分号/空格分隔，去重升序，丢弃越界值
- **提前提醒**：第 N 次验证，从第 `N - VERIFY_LEAD_FRACTIONS`（=2）次治疗日起进入待办
- 完成后点「标记已验证」，写入 `verifyAt.done` 数组
- 改了次数列表后，存活的 `done` 项会被清理（避免残留无效标记）

### 4.6 日历人数统计

**用户需求**：「在日历上标注治疗中几人、今日结束几人、开始放疗几人，点击看具体信息。」

| 指标 | 含义 |
|---|---|
| **治疗中** | 当天有治疗安排的人**次** |
| **始** | 当天是某人**首个**治疗日 |
| **终** | 当天是某人**最后**治疗日 |

⚠️ **归档患者盲区**（曾踩过的坑）：`inTreat()` 只筛 `status === '在治'`。患者如果在最后一个治疗日被归档为"治疗完成"，他就从 `inTreat()` 消失了 —— 于是「今日结束」永远是 0。

**解法**：`calStatScope()` 把范围放宽为 **在治 ∪ 近期结束的归档患者**（`CAL_STAT_LOOKBACK_DAYS = 90` 天内结束的）。并且用**排程日期**判断结束，而不是 `completedAt`。

月度统计里，`始`/`终` 按**人**去重，`治疗中` 按**人次**计。

### 4.7 全局 AI 对话（v0.21.0）

顶栏 💬 进入 `view.page = 'aichat'` 的独立页，用自然语言修改 / 管理已录入的数据。

**核心安全设计：两阶段（先方案、后执行）**
1. 请求：`aiRequest(cfg, messages)`（多轮底座；`aiChat` 只是它的单轮薄包装）。
   messages = system 提示词 + 历史（**只发文本**）+ 本轮
   `【患者数据】<aiChatRoster() 的 JSON>

【用户】原文`。
   - `aiChatRoster()`：在治患者给全字段 + 备注（内容截 100 字）+ 疗程摘要；
     归档患者**只给 id/姓名/住院号/病区床号/状态**（不把整库塞进提示词）。
2. 模型只输出 `{"reply":"...","actions":[...]}`。`aiChatParseReply` 容错：
   markdown 代码块、单个 op、直接给 actions 数组（**数组必须先于 object 分支判断**）。
3. `aiChatPrepare(actions)` 逐条校验 → `{list, preview, skipped}`：
   - 支持的 op：`update`（16 个白名单字段）、`status`、`note_add` / `note_update` /
     `note_delete`、`course_add`、`course_delete`
   - `patientId` 必须命中真实 id（模型编的 id → 「没找到该患者」）；按姓名匹配时
     **同名多人直接报错**不瞎猜
   - 字段值走 `aiChatCastField`：性别/目的/技术走 `matchEnum`，年龄/次数取数字，
     剂量取小数，日期归一成 `YYYY-MM-DD`，姓名不许改空；无法识别 → 该字段跳过并提示
   - 未知 op / 未知字段 / 非法状态 / 空备注 → 写进 `skipped`，界面会说明「已忽略」
4. 界面把 `list` 渲染成「待确认的修改（N 项）」卡片 + 可读预览（`aiChatPreviewText`：
   「修改「张三」：床号：12 → 15」）。**此阶段一个字段都不写**。
5. 点「✓ 确认执行」→ `aiChatApply(list)` 逐条 `aiChatApplyOne` 后 `save()`；
   点「取消」→ 只标记 `dismissed`。已执行 / 已取消的卡片不再可点。

**不落库**：`aiChatLog` / `aiChatBusy` / `aiChatSeq` 是内存变量，刷新即清；不新增
localStorage 键，不改 `LS_KEY` / `SCHEMA_VERSION`。请求带序号 `aiChatSeq`，
清空对话后到达的旧响应会被丢弃。

**导航**：`aichat` 是一种新的 page（`navSnap()` 里 tab/pid 均为 null），
进入时 `navSync` 压一层，系统返回 / ‹ 回到进入前的页面（含患者详情的 pid）。

### 4.8 日历「未来 14 天日程」默认折叠（v0.21.0）

`renderOverallCal()` 的 `upcoming` 区块改为 `<div class="calup" id="calUpcoming" hidden>`，
标题右侧放「▸ 展开 / ▾ 收起」按钮（`data-act="cal-upcoming-toggle"`，状态存
`view.calUpcomingOpen`，**只存内存**）。折叠**不等于不渲染** —— 明细仍在 DOM 里，
只是被 `.calup[hidden]{display:none}` 隐藏（`hidden` 属性在带 `display:flex` 的
容器上会被 CSS 覆盖而失效，故必须显式写 `[hidden]{display:none}`）。
### 4.9 简洁版界面：原版 / 简洁版切换（v0.22.0）

**定位**：只是**一套并行的渲染 + 样式**，不是第二份应用。数据、存储键、`data-act` 动作全都不变。

- 模式状态：`view.uiMode`（`'classic' | 'slim'`）；持久化到独立键 `radiotherapy.uimode`
  （`uiModeLoad()` / `uiModeSet()`）。**默认 classic**；非法值安全回落 classic。
- 样式开关：`render()` 开头 `document.body.classList.toggle('slim', uiSlim())`；`body.slim ...` 只做覆写
  （卡片去投影改描边、pbed 改青、隐藏 `.cal-legend`、`.cal-cell .statrow` 等）。
- 入口：顶栏 `#btnUiMode`（`data-act="ui-toggle"`，仅 `page === 'tab'` 显示，文案写**将要切到的模式**）。
- 分派：`render()` 的四个标签页分支各走 `uiSlim() ? renderXxxSlim() : 原函数`；
  `renderPatientPage()` 里首屏 `uiSlim() ? patientSlimTop(...) : 原 hero+进度卡`。
- 简洁版渲染函数：`renderWardSlim / wardCardsSlimHtml / wardCardSlimHtml / renderTodoSlim /
  todoCardSlimHtml / calStatBadgesSlim / renderCalSlim / renderDoneSlim / patientSlimTop`。
- **取数同源**（防「同值不同命」）：
  - 日历页把原 `renderOverallCal()` 的取数抽成 `calModel()`（cells / monthStat / upcoming …），
    经典版与简洁版都调它；
  - 详情页把 `patientProgressCards()` 拆成 `patientProgressUnscheduledCard()` +
    `patientProgressCard()` + `patientCalHtml()`（经典版输出与拆分前逐字一致），
    简洁版详情复用 `patientCalHtml()` 与 `verifySummaryHtml()`；
  - 在治 / 待办直接复用 `inTreat/wardGroups/wardMatch/buildTodo/todoGroups`。
- `wardSearchLive()` 按 `uiSlim()` 选择 `wardCardsSlimHtml` / `wardCardsHtml`（搜索框不失焦、卡片不「变回原版」）。
- 保留的入口：简洁版在治页把「AI 导入」做成文字按钮、添加患者做成右下 FAB（`position:fixed`，
  桌面居中布局在 `@media (min-width:700px)` 里按 560 栏宽校正）；详情页保留编辑 / 改床 / 放疗验证 /
  4 个排程按钮 / 删除患者等全部 `data-act`。


---

## 五、技术栈与依赖

### 5.1 生产运行时（零依赖）

| 技术 | 用途 | 说明 |
|---|---|---|
| 原生 HTML5 | 结构 | 单文件 |
| 原生 CSS3 | 样式 | CSS 变量做主题，内联 |
| 原生 ES5 风格 JavaScript | 逻辑 | **刻意不用 ES6+**：兼容旧 WebView，且不需要转译 |
| localStorage | 数据持久化 | 同步 API，约 5–10MB 上限 |
| Service Worker | 离线缓存 | `sw.js` |
| WebCrypto (`crypto.subtle`) | 云同步加密 | PBKDF2 + AES-GCM，**需 https 或 localhost** |
| Web App Manifest | PWA 安装 | `manifest.webmanifest` |

**没有**：npm 包（运行时）、框架、打包器、转译器、CSS 预处理器、后端服务、数据库。

### 5.2 开发期工具（Node.js，仅本地跑测试用）

`dev-tools/` 下有 19 个测试套件 + 3 个脚本。它们**只读取 `index.html`，从不修改源码**。

| 工具 | 用途 |
|---|---|
| `test-compat.js` | ★ **兼容性门禁**（58 项）—— 守 8 条跨版本契约 |
| `qa-audit.js` | 12 项历史缺陷的验收（108 项） |
| `test-sync.js` | 云同步全链路，模拟 GitHub API（81 项） |
| `test-settings-sync.js` | 设置层云同步（86 项） |
| `test-autosync.js` | 定时自动同步（130 项） |
| `test-caltodo-verify.js` | 日历统计/待办/验证（89 项） |
| `release.sh` | ★ **一键发布**（测试 → 扫描 → 提版本 → 推送 → 验线上） |
| `pack-asset.sh` | ★ **打包项目资产**（校验 → 打包 → 快检，供上传网盘） |
| `scan-dates.sh` | 跨日期扫描（防"只在今天绿"） |

**测试桩模式**（所有套件共用）：用对象打桩 `document` / `window` / `localStorage` / `fetch`，然后 `eval(js)` 加载应用代码，直接调用内部函数断言。

### 5.3 云同步的加密参数

```
PBKDF2-SHA256，250,000 次迭代（SYNC_ITER）
  → 派生 AES-GCM-256 密钥
  → 加密整个 payload
  → Base64 后存入 GitHub Secret Gist 的单文件 rt-sync.json.enc
```

- 每次加密使用**随机 salt 和 IV**（同明文两次密文不同）
- 密码错误时捕获 `OperationError`，转为可读提示"密码不对"
- 云端载荷结构：`{ app, appVersion, schema, savedAt, device, state, settings }`

> ⚠️ **`cache: 'no-store'` 是强制要求**。GitHub Gist API 响应带 `max-age=60`，
> 不加这个参数会导致"刚上传完立刻拉取"读到 60 秒前的旧数据。

---

## 六、部署与运行方式

### 6.1 线上部署（GitHub Pages）

```
仓库: git@github.com:Kyouyama-Kazusa/RTmanager.git
      git 根目录 = radiotherapy-ward/
分支: main
Pages: 从 main 根目录发布
地址: https://kyouyama-kazusa.github.io/RTmanager/
```

**`.nojekyll`** 必须存在（否则 GitHub 的 Jekyll 处理会干扰）。已由兼容性门禁守护。

### 6.2 本地开发

```bash
# 最简单：直接双击 index.html
# 但云同步加密需要安全上下文，用本地服务器：
cd radiotherapy-ward
python3 -m http.server 8080
# 打开 http://localhost:8080
```

### 6.3 ★ 发布流程（**必须走脚本，不可手工推送**）

> **用户于 2026-10-08 明确要求：每次更新除了推送 GitHub，还要同步推送到项目资产（网盘）。
> 这是一条**长期约定**，不是一次性任务。请勿只做第一步就收工。**

发布分**两步**，缺一不可：

#### 第一步：发布到 GitHub Pages（应用本体）

```bash
bash dev-tools/release.sh "这次改了什么"
```

脚本依次执行 5 步，**任一失败即中止，不会带着问题推送**：

| 步骤 | 内容 |
|---|---|
| 1/5 | 回归测试 22 个套件（含兼容性门禁） |
| 2/5 | 跨日期扫描（排程相关套件 × 4 个日期） |
| 3/5 | **自动递增** `sw.js` 的 `CACHE` 版本号（仅应用资源有改动时） |
| 4/5 | `git commit` + `git push` |
| 5/5 | 轮询验证 Pages 生效（比对线上/本地版本号与字节数） |

> ⚠️ **为什么必须提缓存号**：`sw.js` 用 `CACHE` 名做缓存隔离。
> 不提版本号，已安装到桌面的用户会**永远停留在旧版本**（Service Worker 不会主动换缓存）。

**发布演练**（不推送，只验证）：

```bash
DRY_RUN=1 bash dev-tools/release.sh "消息"
```

> ⚠️ 注意：演练**也会**递增 `CACHE`（第 3 步照跑）。所以"演练 + 正式发布"会让版本号跳两格（如 v17→v18→v19）。这是已知行为，不是 bug。

#### 第二步：同步到项目资产（完整交接包）

```bash
bash dev-tools/pack-asset.sh
```

脚本执行 4 步：前置检查（版本/提交/仓库干净度）→ 回归校验（**防止把坏版本打进资产包**）
→ 打包到 `/workspace/RTmanager-v<版本>-<日期>.zip` → 完整性快检。

打包规则（与首次上传保持一致，勿随意更改）：

| 项 | 规则 |
|---|---|
| 顶层 | `RTmanager/` 目录（解压不散落） |
| 内容 | 整个工作区：应用 + 文档 + `dev-tools/` + `.workbuddy/` + **完整 `.git` 历史** |
| 排除 | 旧资产包 `*.zip`、`*.pyc`、`__pycache__`、`.DS_Store` |
| 命名 | `RTmanager-v<版本>-<日期>.zip`，如 `RTmanager-v0.13.2-2026-10-08.zip` |

> **为什么名字里带版本号**（2026-10-08 用户要求）：原先只用日期命名，同一天发两次
> 必然撞车 —— 要么覆盖旧包（丢历史），要么被网盘自动改成 `...(1).zip`（名字里多出
> 空格和括号，后续脚本引用还得转义）。带上版本号后同一天多版本天然不同名。
> 只有「同版本同一天重复打包」才会再加 `-2` 后缀，那种情况本身就该怀疑是误操作。

**⚠️ `pack-asset.sh` 只负责"备好包"，不负责上传。** 原因：网盘上传需要 MCP 工具
（`tdrive.file_upload`）签发的**临时凭证**（`confirm_key` / `task_id` /
`x-cos-security-token`），纯 bash 脚本拿不到签名。

上传必须由**智能体**完成，三步：

| 步 | 动作 |
|---|---|
| 1 | `tdrive.file_upload`：`dir_id` = 项目网盘根，`file_name` / `file_size` 照脚本输出填，建议 `conflict_strategy=rename`（保留历史包） |
| 2 | `curl -sSL -X PUT` 上传（凭证与 URL 由第 1 步返回） |
| 3 | `tdrive.file_upload_complete`：回填 `confirm_key` + `task_id` 落库 |

> ⚠️ **踩过的坑（务必避开）**：上传凭证的 `Authorization` 头里含 `&` 和 `;`。
> 直接拼在 `curl` 命令行里会被 shell 转义破坏，表现为 **403** 或
> **`InvalidAccessKeyId`**。必须写进 **curl 配置文件**执行：
>
> ```bash
> cat > /tmp/up.conf <<CONF
> url = "<第 1 步返回的完整 URL>"
> request = "PUT"
> upload-file = "/workspace/RTmanager-v<版本>-<日期>.zip"
> header = "Authorization: <原样粘贴，勿改写>"
> header = "Content-Type: application/zip"
> header = "x-cos-acl: default"
> header = "x-cos-security-token: <原样粘贴>"
> ...
> CONF
> curl -sSL --config /tmp/up.conf -w "\nHTTP=%{http_code}\n"
> ```
>
> 成功标志：`HTTP=200` 且退出码 0。之后务必做**回程校验**（下载回来 `sha256sum`
> 比对），确认上传无损。

**项目资产坐标**：

```
项目网盘根目录 dir_id：awpKWAQQgNgW
资产库使用指南（根目录内 PDF）：file_id = anLmsQKGqReq
历史资产包样例：RTmanager.zip（2026-10-05，file_id = aKTWrdbhIGKB）```

#### 两步都做完，才算发布完成

| 检查项 | 期望 |
|---|---|
| GitHub Pages | 线上版本号 / 缓存号与本地一致，8 个 PWA 资源全 200 |
| 项目资产 | 网盘目录内出现带版本号的 zip（`RTmanager-v<版本>-<日期>.zip`），回程 SHA256 与本地一致 |

### 6.4 用户侧安装

- **iOS**：Safari 打开 → 分享 → 添加到主屏幕（走 `apple-touch-icon.png`，iOS 不认 SVG）
- **Android**：Chrome 打开 → 菜单 → 安装应用（走 `manifest.webmanifest`）

---

## 七、★ 兼容性与可维护性的设计原则与约束

这是本文档**最重要的章节**。用户明确要求：

> 「在系统进行普通更新或大版本更新时，必须保证对历史数据的向后兼容，确保系统运行的稳定性；
> 代码需保持简洁高效，避免冗余代码和重复逻辑，便于长期频繁的更新与维护。」

以下设计原则就是为了满足这两条要求。**它们不是建议，是约束** —— 兼容性门禁会把违反者挡在发布之外。

---

### 原则 1：只增不改 —— 数据格式的向后兼容底线

**规则**：

| 允许 | 禁止 |
|---|---|
| 新增字段 | 改 `LS_KEY`（`radiotherapy.v1`） |
| 新增枚举值 | 改 `SCHEMA_VERSION` 的**含义** |
| 新增 localStorage 键 | 改已有键名 |
| 新增可选字段 | 改已有字段的类型或语义 |

**理由**：浏览器按 key 存数据。改了 key，老用户打开的瞬间就是"空应用"。而字段语义变更（如 `status` 从存中文改存数字）会让所有历史记录变成垃圾。

**落地手段**：
- `SCHEMA_VERSION` 只增不减，且版本号只在**真正需要格式转换**时才递增
- 兼容性门禁**契约 1** 逐条断言 10 个键名仍在源码中
- 迁移提示 `migrateNotice` 让用户知道发生过转换

---

### 原则 2：`keepExtra` —— 新字段永远不会被静默丢弃 ⭐

这是整个项目**最巧妙、也最容易被误解**的一个模式。

**问题**：`normalize()` 是"声明式"的 —— 它显式列出每个字段做校验/转换。但这样一来，**没被列出的字段就会被丢掉**。历史上 BUG-03（`tplBase` 丢失）和 BUG-02（`boostFractions`/`stopDate` 丢失）都是这个原因：新版本加了字段，但 `normalize` 没同步更新，用户升级一次就丢一次数据。

**解法**：`keepExtra(src, out)` —— 把 `src` 里"`out` 尚未包含"的字段**原样带上**。

```js
function keepExtra(src, out) {
  if (!src || typeof src !== 'object') return out;
  Object.keys(src).forEach(function (k) {
    if (!(k in out) && src[k] !== undefined) out[k] = src[k];
  });
  return out;
}
```

用法：

```js
out.patients.push(keepExtra(p, {
  id: p.id || uid('p'),         // ← 显式声明：需要转换/校验的字段
  name: p.name || '',
  // ... 其余需要处理的字段
}));
// p 里其他所有字段（包括未来版本才有的）自动保留
```

**为什么这解决了未来兼容**：

假设 v0.13 加了字段 `someNewField`，而**用户的数据里已经有了**（比如他从别的设备导入了新版本产生的数据），此时他用旧版本打开：

- 没有 `keepExtra`：`someNewField` 被丢弃。用户再用新版本打开，数据已经没了。
- 有 `keepExtra`：字段原样保留。用户升级后数据完好。

**这实现了一个关键性质：向前兼容（未来字段不丢）与向后兼容（旧数据能读）同时成立。**

**约束**：兼容性门禁**契约 4** 会注入一个带未知字段的患者，断言它原样保留。任何绕过 `keepExtra` 的重写都会被拦下。

**同样适用于所有子结构**：`pauses`、`extras`、`reactions`、`followupPlans`、`notes`、`courses`（及周期/给药两层）条目都走 `keepExtra`。契约 3 逐条守护。

---

### 原则 3：`normalize` 只补齐，不丢弃

**规则**：归一化函数**只做补默认值和格式转换**，绝不因为"不认识"就删数据。

```js
// ✅ 正确：不认识的状态值退回安全默认，但不删患者
var st = PATIENT_STATUSES.indexOf(p.status) >= 0 ? p.status
  : (LEGACY_STATUS_MAP[p.status] || '在治');

// ✅ 正确：单个异常条目跳过，不影响其余患者
if (!p || typeof p !== 'object') return;
```

**旧值要显式映射，不能靠默认值兜底**：

```js
var LEGACY_STATUS_MAP = { '暂停': '在治', '随访中': '治疗完成' };
```

v0.1 的「暂停」在新版语义里由 `pauses` 中断区间表达，所以状态应回到「在治」并保留中断记录。这种映射**必须显式写出**，否则用户升级后患者状态会被静默改错。

---

### 原则 4：数据安全三道保护

**规则**：任何可能损坏数据的路径都要有保护。

| 保护 | 机制 | 守它的契约 |
|---|---|---|
| **迁移可回退** | 低版本数据进入时，先把原始 JSON 存进 `radiotherapy.backup.v<n>.<date>`（保留 3 份） | 契约 2 |
| **读失败不写** | 解析失败 → `loadError = true` → `save()` 直接拒绝并提示用户先导出抢救 | 契约 6 |
| **归一化容错** | 单个患者/条目异常不影响其他 | 契约 3 |

**为什么"读失败不写"如此关键**：如果数据损坏（比如存储被截断）而代码继续运行，用户点"添加患者"会触发 `save()`，把**空 state 覆盖掉原来那份损坏但可抢救的数据**。这道保护把"数据损坏"从灾难降级为"可恢复故障"。

配套的抢救出口：`exportRawData()` 把读不出来的原始文本原样导出，供人工恢复。

---

### 原则 5：`done` 用推算，不用手工标记

**规则**：能从既有数据推导出来的状态，绝不新增一个需要手工维护的字段。

治疗是否完成 = `计划日期 <= 今天`。**不设 `isDone` 布尔字段。**

**为什么这对可维护性至关重要**：手工标记的字段会带来三件事 ——
1. 医生忘点就状态错
2. 导入/合并数据时新旧标记冲突
3. 每次加功能都要检查这个字段的一致性

改日期或改治疗日自动让整个疗程重新推算，不需要修正任何标记。当天实际没做 → 录一次**中断**（一个语义明确的动作），而不是去改标记。

---

### 原则 6：单一收口点 —— 避免重复逻辑

**规则**：有"所有路径都必须经过"的逻辑，就设一个唯一收口函数，不要在 N 个调用点各写一遍。

| 收口点 | 收口了什么 | 受益 |
|---|---|---|
| `save()` | 数据变更 → 触发自动同步 | 不必改 36 个调用点 |
| `saveSettings()` | 设置变更 → 触发自动同步 + 打变更标记 | 集中 11 个设置写入点 |
| `bind()` 的 `acts` 路由 | 92 个 `data-act` 动作 | 事件绑定只有一处，新增动作只加一行 |
| `computeSchedule()` | 全部排程语义 | 待办/日历/随访都从这里派生 |
| `mergeLayer()` / `installOverride()` | 覆盖层合并 | 节假日/调休/模板共用一套逻辑 |
| `render()` | 全量重绘 | 不必写局部更新逻辑 |

**冗余代码的识别信号**：
- 同一段日期计算出现在 3 个地方 → 提取成工具函数
- 同一个"是否在治"判断散落各处 → 用 `isActive(p)`
- 两处 `localStorage.setItem` 直接写同一个键 → 合并到一个函数并加收口

> 💡 代码库里刻意保留了一批**极短的语义函数**（`isActive` / `inTreat` / `openReactions` / `todayItems`）。
> 它们只有一两行，但让调用处读起来像自然语言。**不要为了"减少函数数量"把它们内联。**

---

### 原则 7：默认不破坏 —— 新功能必须可关闭

**规则**：新增的**有副作用**的功能（联网、写外部服务、改变既有行为）必须：
1. 默认**关闭**
2. 在设置里有开关
3. 不开启时行为与旧版本完全一致

已遵循的例子：
- 云同步 / 自动同步：默认关闭，需用户主动配置 Token
- AI 识别：默认关闭，需填 API Key
- 放疗验证：留空 = 不验证（默认无此行为）

**理由**：医生不会看更新日志。一个默认开启的新功能可能在生产环境制造混乱。默认关闭让升级成为**无感操作**。

---

### 原则 8：老备份 / 老应用双向跳过

**规则**：新增同步字段时，两个方向都要能优雅降级。

| 场景 | 期望行为 |
|---|---|
| 老备份文件 → 新应用 | 缺 `settings` 字段 → **静默跳过**，不清空本机设置 |
| 新备份文件 → 老应用 | 多出 `settings` 字段 → 老应用**忽略**（`settings` 是兄弟字段，不影响 `patients` 解析） |
| 老应用 ↔ 新应用同步 | 老应用不解密新字段，但 `state` 部分照常工作 |

**实现方式**：新字段加在**协议顶层**（`settings` 与 `state` 平级），而不是塞进 `state` 内部。这样老应用的 `payload.state.patients` 解析完全不受影响。

---

### 原则 9：合并必须处理"删除" —— 否定性事实优先

这是**设置同步**里最关键的一条，也是踩过 bug 的地方。

**矛盾**：用户要求"合并（不覆盖本机已有的）"，同时要求"删除也算变更"。这两条在实现上**互相拉扯**：

- 无脑"本机优先" → 云端删掉的节日被本机"复活"
- 无脑"云端优先" → 本机刚录的节日被云端覆盖

**自洽解**（`installOverride`）：

```
① 两边都是具体值        → 本机优先
② 任一方是 null         → 取 null（删除优先）
③ 本机没有、云端有具体值 → 取云端
```

**为什么 ② 必须压过 ①**：`'国庆'` 表达的是**肯定性事实**（那天是假期），`null` 表达的是**否定性事实**（那天不该是假期）。冲突时让否定先落地，两台设备的排程才可能收敛到同一结果。

**推广到任何"合并"逻辑**：语义上带"否定/删除"含义的标记，优先级必须高于带"设置值"含义的标记。

---

### 原则 10：变更检测用内容指纹，不用时间戳

**规则**：需要判断"某个东西变过没"，比对**内容指纹**，而不是"最后修改时间戳"。

自动同步要判断"数据变过没"：
- 患者数据比 `state.updatedAt`（它由 `save()` 维护）
- 设置比 `settingsSig()`（`exportSettings()` 的 JSON 指纹）

**为什么设置不能用时间戳**：设置**不走 `save()`**，没有统一的写入时间戳；而且应用打开时不写 `localStorage`（`settingsDirtyAt` 只是内存标记，刷新就没了）。内容指纹最稳。

**顺带的正确性要求**：手动上传、自动上传、拉取合并 **三条路径的收尾都要更新指纹**，否则会"刚传完又传一次"。

---

### 原则 11：测试是发布门禁的一部分

**规则**：任何改动都要跑测试；**涉及兼容性的改动还要做故障注入**。

**22 个套件 / 2,271 项断言**全部只读 `index.html`，用 DOM 打桩 + `eval` 加载源码。

**最关键的一条经验**（踩过两次坑）：

> **凡是断言"没有发生 X"，必须先确认"该发生的 Y 已经发生完"。**
> 否则绿的是时序，不是逻辑。

具体教训：
- `test-autosync.js` F1：`await tick(40)` 太短，PBKDF2 25 万次迭代还没算完，
  `pushes().length === 0` 成立是因为**加密没结束**，而不是因为空数据保护生效。
- `test-autosync.js` pagehide：兜底请求是 fire-and-forget、不设 `autoSyncBusy`，
  `drain()` 等不到它 → 偶发失败。改为**显式轮询等待请求出现**。

**故障注入**（fault injection）：故意破坏应用代码，确认测试**变红**。这是证明测试非空转的唯一手段。

```bash
# 例：删掉 keepalive 属性，断言必须变红
# 结果：从 130/0 变成 129/1 ✔ 测试有效
```

⚠️ **故障注入必须从干净基线出发**。曾经踩过：恢复脚本从"已被注入的文件"再备份，
导致空实现被写回正式代码（表现为 13 项红）。**用 git 或独立副本做基线。**

**跨日期扫描**：排程相关套件要在多个日期下重跑，避免"只在今天绿"。

```bash
bash dev-tools/scan-dates.sh    # ⚠ 必须用 bash（zsh 下 for 循环不做单词分割 → 假绿）
```

---

### 原则 12：注释写"为什么"，不写"是什么"

**规则**：代码说清楚做了什么，注释说清楚**为什么这样做**、以及**什么不能改**。

看看代码库里注释的实际写法：

```js
/* 今日治疗项（若有） */
function todayItemOf(p) { ... }        // 简单函数：一行说明即可

/* 完成状态按日期推算：计划日期 ≤ 今天即视为已完成。
   异常（当天确实未做）通过「中断/顺延」修正，无需逐次手工标记。 */
                                        // 关键设计决策：解释"为什么这样设计"

/* 键名一旦发布就不能再改，否则老用户的数据将读不出来 */
                                        // 保护性警告：告诉后人"不要动"
```

**「不要动」类注释要显式写出来**。反面例子：`mergeOverride` 最初注释写"本机优先"，
但实现需要"删除优先"，结果实现按注释写错了 —— 是测试抓出来的。所以注释必须反映**真实意图**，而不是一句含糊的口号。

---

### 原则 13：性能约束 —— 数据量小，但不做无谓重算

**现状**：单科病房患者量级在几十到几百，localStorage 容量通常不是瓶颈。

**约束**：
- `computeSchedule` 最多循环 5000 次（`guard` 防死循环）。**不要在一个循环里反复调用它。**
- 渲染是**全量重绘**（`render()` 重写 innerHTML）。这在当前数据量下够快，但**不要加动画或局部更新框架** —— 那会增加复杂度而无收益。
- 快照（`radiotherapy.snap.*`）每天一份，保留 7 份；备份保留 3 份。**不要无限制增长**。

---

### 原则 14：改动前的自查清单

发布前逐条过一遍：

- [ ] 有没有改 `LS_KEY` / 已有 localStorage 键名？（**绝对不能**）
- [ ] 新增了患者字段吗？→ 确认走 `keepExtra`，且兼容性门禁契约 4 会验证
- [ ] 新增了 AI 可识别字段吗？→ 确认**三个搬运点**（`normalizeAiPatients` / `syncAiDraftFromSheet` / `commitAiDraft`）都搬了，且**复核界面渲染了输入框**（漏一处 = 「识别到了但导入后丢了」）
- [ ] 新增了子结构条目字段吗？→ 确认该子结构的 `keepExtra` 里有
- [ ] 改了 `computeSchedule` 的语义吗？→ 跑跨日期扫描，检查待办/日历/随访是否连带出错
- [ ] 新增了有副作用的功能吗？→ 默认关闭 + 设置开关
- [ ] 动了云同步协议吗？→ 检查老备份/老应用双向兼容，且 **Token 与密码没进 payload**
- [ ] 有没有遍历 `followupPlans` 时忘了过滤 `TEMPLATE` 影子行？
- [ ] 有没有重复逻辑可以收口到一个函数？
- [ ] 22 套件全绿（约 2,271 项断言）？跨日期扫描全绿？
- [ ] 改同步逻辑的话，做故障注入了吗？
- [ ] 走 `release.sh` 发布，缓存号已递增？

---

### 原则 15：AI 通道新增字段必须过「三搬运点 + 一渲染点」

AI 导入链路有 **4 个必改点**，漏任何一个都会造成**静默丢数据**（不报错，用户以为存上了）：

| # | 位置 | 漏掉的后果 |
|---|---|---|
| 1 | `normalizeAiPatients` | 模型识别到了，进不了草稿 |
| 2 | 复核界面输入框 | 用户看不到、改不了 |
| 3 | `syncAiDraftFromSheet` | 用户改了，回不到草稿 |
| 4 | `commitAiDraft` | 一切正常，**导入后没了** |

v0.16.0 的病区/床号把这四点抽成了 `AI_EXTRA_FIELDS` + `aiExtraOf()`，避免「三处各写一遍」。

**为什么不塞进 `AI_FIELDS`**（三条理由，写在这里防止后人"顺手合并"）：

1. `AI_FIELDS` 是**参与缺失提示**的字段表 —— 病区/床号是可选定位信息，缺了不影响导入与排程，塞进去会让每条识别结果都被标记「待补」（噪音）
2. `test-ai.js` 对 `AI_FIELDS.length === 15` 有**硬编码断言**，扩表要连带动多处
3. 它们是纯字符串，无需枚举映射与数值清洗，处理路径本就不同

**同理：「其他治疗」走独立通道**（数组 vs 扁平单值，会破坏 `aiRowEmpty`/`aiMissingOf`/`sheetValues` 三处的单值假设）。

---

### 原则 16：列表排序用「自然序」，不要用字符串序 / 拼音序

在治页按「病区 → 床号」排（v0.18.0 起恒为分段分组，见原则 26）是交班找床的主力功能，排序错一位就是**临床上的误导**。两个反直觉的坑：

| 写法 | 结果 | 为什么错 |
|---|---|---|
| `bedNo` 直接字符串比较 | `12` 排在 `2` 前面 | 逐字符比 `'1' < '2'` |
| `localeCompare('zh')` 排病区名 | **二**病区排在**一**病区前面 | 中文 collation 按拼音：「er」<「yi」 |

正确做法（`bedKey()` / `wardKey()`）：**提取序号再比数字**——

- 床号：主号 → 副号 → 原文（`12-3` 与 `12` 同主号，按副号区分）
- 病区：阿拉伯数字优先，其次中文数字（一…十），无序号者（如「东区」）排在同号之后

**无病区/无床号者恒排最后**：这类患者是「还没定位」的，插到最前会挡住真正要找的床位。

---

### 原则 17：过滤/搜索状态只存内存，不落库

`view.wardKw` / `view.wardSort` **刻意不进 localStorage**。

理由：搜索是**临时视图状态**（找床、交班时随手筛一下）。落库后第二天打开应用会看到
「在治患者只有 3 位」——而数据一条没少，是筛选条件还在。这类「数据看起来丢了」的惊吓
在没有技术支持的门诊环境里代价极高。刷新即回到默认，更符合直觉。

同理，**输入时只就地刷新列表**（`#wardList`），不整页 `render()`：后者会让 `<input>` 失焦，
手机上一打字键盘就收起，功能等于不可用。

---

### 原则 18：`eval` 驱动的测试桩里，`var` 是局部绑定

`dev-tools/test-*.js` 用 `eval(js)` 加载应用源码。这里有**两个层次**的坑：

1. `function foo(){}` 在 eval 中**创建全局绑定** → 测试里可直接调用（`buildDemoState()` 就是这么用的）
2. 但 `var state` / `var view` **只在 eval 作用域内** → 测试里写 `state = x` 只改到测试自己的
   同名变量，**应用内部仍指向旧对象**。表现为「render() 渲染的是旧数据」。

v0.16.0 的解法（`test-buttons.js`）：

```js
eval(js
  .replace(/^var state = emptyState\(\);$/m, 'global.state = emptyState();')
  .replace(/^(\s*)state = (normalize\(|emptyState\(|buildDemoState\(|\{ version)/gm,
           '$1global.state = $2'));
```

**注意**：只在声明处写 `var state = global.state = ...` **不管用** —— eval 里的 `var` 会遮蔽，
后续赋给 `state` 不再同步到 global（实测 `global.state !== state`，白折腾一轮）。
必须**删掉 var 声明**，全篇统一改写为 `global.state = ...`。

这个坑陈年未暴露：老用例都沿用 `state = buildDemoState()`（同一对象引用，靠 mutate 生效），
只有「整体替换 state」的新用例才会踩到。

另一个相关的桩限制：`getEl('view').innerHTML` 是纯字符串，**内部元素（如 `#wardCount`）并不存在**。
断言必须从 HTML 字符串里正则提取，不能用 `getEl('wardCount').textContent`。

---

### 原则 19：同一份「当日名单」只能有一个取数口径

v0.16.0 新增「归档患者也要能点开看」的需求后，总日历上出现了**三处**各自取数的当日名单：

| 位置 | 取数函数 | 用途 |
| --- | --- | --- |
| 日历格子 `byDate` | `calStatScope()` | 画「治疗 N / 终 N」 |
| 统计 `dayStat()` | `calStatScope()` | 格子徽章 + 月汇总 |
| 日详情弹层 `sheetDayOverall()` | ~~`inTreat()`~~ → `calStatScope()` | 点日期看名单 |
| 「未来 14 天日程」`upcoming` | `inTreat()`（后天再过滤一次） | 只看在治 |

前两处 v0.16.0 已统一到 `calStatScope()`，**弹层漏了** —— 于是格子上画着「终 1」，
点进去名单却是空的。这是「同值不同命」缺陷家族的第 5 次复发。

**规则**：新增任何「某日有谁」的展示面时，必须显式回答「范围是 `inTreat()` 还是
`calStatScope()`」，并在注释里写明理由。二者语义不同且都合法：

- `inTreat()` —— 只含**在治**；用于「要去做的事」（待办、未来 14 天日程）
- `calStatScope()` —— 在治 + 排程末日落在 90 天回看窗口内的归档；用于「历史上这天发生了什么」（日历、名单）

**推论**：`dayStat().treating` 是「这天排了几个人」，**不看状态**。任何需要「在治人数」
的地方必须自己再 `filter(p => p.status === '在治')` —— 日详情弹层的概览条「N 治疗中」
就踩过这个坑，把已归档患者算成了「治疗中」。

---

### 原则 20：断言不能「复述产品逻辑」

写测试时，最诱人又最没用的写法是把产品里的判断在测试里重抄一遍：

```js
/* ✘ 自我印证：我把产品改回「无条件待治疗」做故障注入，套件竟然全绿 */
const badge = (p.status === '在治' ? '待治疗' : p.status);
ok(badge !== '待治疗', '归档患者不得标待治疗');
```

这段代码**恒真**，与产品实际渲染无关。正确做法是把渲染结果读出来断言：

```js
/* ✓ 打真实 HTML */
sheetDayOverall(futureDate);
const body = getEl('sheetBody').innerHTML;
ok(body.indexOf('待治疗') < 0, '失访患者的未完成日次不得标「待治疗」');
```

**验收标准**：每条新断言都要能用一次故障注入打红。打不红就说明它没在测东西 ——
v0.16.1 期间就有一条这样的空断言，是故障注入把它揪出来的。

**配套坑**：断言必须**真的把代码路径驱动到**。当时我把 `sheetDayOverall(futDate)` 写成
`sheetDayOverall(patient)`（函数收的是日期字符串），内部 `parseD('[object Object]')` 抛异常，
而异常被包在 `if (未完成) … else …` 的分支里，测试报「跳过」→ 全绿假象。**驱动型断言的第一个
断言应该是「body 非空」**，先证明路径真的跑到了。

---

### 原则 21：跨日期扫描是「只在今天绿」的唯一解药

`bash dev-tools/scan-dates.sh`（**必须显式 `bash`**，zsh 不会对未加引号的 `$dates` 做词分割）
把排程相关套件在 14 个日期各跑一遍。它在 v0.16.1 又一次立功：

新写的用例取「明天」作为靶日期，而**明天可能是周末或法定节假日** ——
`computeSchedule` 那天排不出治疗，`find(it => it.date === 明天)` 返回 undefined，用例在
10 个日期上红。修复方式是让用例自己**勘定**一个真实治疗日，而不是硬编码日期偏移：

```js
const scout = mk({ name: '__scout__', startDate: today, fractions: '30' });
const futDate = computeSchedule(scout).find(x => x.date > today).date;  // 跨日期安全
```

任何依赖「某天是/不是治疗日」的用例，都必须通过 `computeSchedule` 实测取值，
**禁止**用 `addDays(today, n)` 直接当治疗日。

---

### 原则 22：需求「持续收敛」时，旧断言必须翻转为反向红线

本项目的 UI 需求是**逐步做减法**的 —— 同一条线上演进了三次：

| 版本 | 日历格内统计 |
|---|---|
| 更早 | 「治疗 N」+ 未完成时写「待治疗」定性文字 |
| v0.16.0 | 「治疗 N」+「已完成 N」 |
| v0.16.2 | 只留「治疗 N」 |

v0.16.1 我写的断言是「**必须**出现「已完成 N」」。下一版用户说要去掉它，
如果我只改产品而不改断言，套件会红 —— 于是很容易产生「那就把这条断言删掉」
的冲动。**删断言是最糟的处置**：它把一条过去的守护永久抹掉。

正确处置是**翻转成正向红线**：

```js
// v0.16.1
ok(/class="tagline done">已完成 \d+</.test(gridHtml), '必须有「已完成 N」');
// v0.16.2 —— 不是删掉，是反过来
ok(gridHtml.indexOf('已完成') < 0,  '★★ 日历格内无「已完成 N」标注（v0.16.2 去掉）');
ok(gridHtml.indexOf('tagline done') < 0, '★★ 日历格内无 tagline done 元素');
```

两条断言都防「回流」：旧版防功能被误删，新版防被误加回。

**配套：删减后必须补「口径不变式」。** 拿掉一项统计，最容易连带出的错是
「剩下的那项口径也松掉」。所以 v0.16.2 新增**逐格核对**：

```js
const segs = gridHtml.split('<div class="cal-cell').slice(1);   // 逐格切
segs.forEach(c => { /* 每格「治疗 N」必须 === dayStat(该日).treating.length */ });
```

**配套：界定「哪些地方的同一措辞是合法的」。** 「已完成」在弹层名单、月汇总、
患者详情页都合法存在，只有格内不能有。所以要显式加一条：

```js
ok(calHtml.indexOf('已完成') >= 0, '★ 「已完成」作为状态词仍存在于页面其他区域');
```

否则下一步「全站去已完成」的误删没人拦。

**判断「能不能一起删」的依据是粒度，不是措辞**：
格内统计 = 单日人数概览；弹层 = 单次治疗状态；月汇总 = 月粒度。

---

### 原则 23：切片取子串，能 `split` 就 `split`，别用正则前瞻

同一个坑我踩了两次，都是「取一段 HTML 做断言」：

```js
/* ✘ 懒惰匹配：格子内部 .statrow 的收尾恰好也是 </div></div>，截断成空串 */
h.match(/<div class="cal-cell[^"]*" data-date="X">[\s\S]*?<\/div><\/div>/)

/* ✘ 前瞻 + 全局：checked 恒为 0，一格都没取到 */
gridHtml.match(/(?=<div class="cal-cell|$)/g)

/* ✓ 按分隔符切开，每段即一个单元 */
gridHtml.split('<div class="cal-cell').slice(1)
```

`split` 的语义是确定的（按字面量切），不受贪婪/懒惰/前瞻范围影响。
断言里凡是要「取第 N 个同类元素」，优先 `split(分隔符)`。
只有确实需要跨层级嵌套匹配时才动正则，并且必须**先打印实际取到的内容**再写断言 ——
本项目的惯例是断言失败时把 `extra` 打出来，所以切片失败会立刻暴露成空串，
而不是静默通过。

---

### 原则 24：删字段时，`keepExtra` 会把删掉的键"搬回来" ⭐⭐

**这是本项目最反直觉、最容易踩的数据坑，v0.17.0 移除 `planStatus` 时实测踩中。**

`normalize()` 末尾对每个患者调用 `keepExtra(p, out)`（见原则 2），它的语义是
**「保留一切 `out` 未声明的键」** —— 这是为了契约 4（未知的未来字段原样保留，
保证云同步双向合并不丢数据）。

**后果**：你从 normalize 的 `out` 对象里删掉一个字段，**它不会消失**。
`keepExtra` 会把它原样搬回来，不报错、不提示：

```js
/* 你以为删了：out 里不再声明 planStatus */
out.patients.push(keepExtra(p, { name: ..., mrn: ... }));   // ← 老数据里的 planStatus 又回来了
```

调试时我打印了一次归一化结果，才发现 `DBG planStatus in result: 已批准` ——
字段看着"删了"，其实备份/导出里永远残留一条 `'待计划'`。

**正确做法：显式声明"主动删除的已知旧字段"清单，且必须在 `keepExtra` 之后执行。**

```js
/* 与 LEGACY_STATUS_MAP 的分工：
   那张表是**映射**（旧字段名 → 新字段名，值保留）；
   这张表是**剔除**（旧字段 → 不存在）。都是"历史包袱的出口"，但语义相反。 */
var LEGACY_DROP_PATIENT = ['planStatus'];
function dropLegacyPatientFields(o) {
  LEGACY_DROP_PATIENT.forEach(function (k) { delete o[k]; });
  return o;
}
// 调用点：先 keepExtra 保留未知字段，再 dropLegacy 剔除已知废弃字段
out.patients.push(dropLegacyPatientFields(keepExtra(p, { ... })));
```

> **区分两种"未声明的键"**：`out` 里没有的键分两类 ——
> 「**未来的未知字段**」（必须保留，契约 4）和「**主动删除的已知旧字段**」（必须剔除）。
> `keepExtra` 无法分辨，所以这个区分只能由**代码显式登记**来承担。
> 删字段时，**把字段名同时登记进 `LEGACY_DROP_PATIENT`，并补一条迁移断言**。

**对应的反向红线**（防止"修复"删过头）：删字段后仍要验 `keepExtra` 的核心职责没被破坏 ——
用一个带未来字段的探针对象，断言未知字段仍被保留：

```js
var probe = keepExtra({ name: 'X', 未来的新字段: 'v9' }, { name: '' });
ok(probe['未来的新字段'] === 'v9', '★★ keepExtra 仍原样保留未知的未来字段（契约 4 未被破坏）');
```

---

### 原则 25：删除一个概念时，先穷举它的**所有**读路径

「流程状态」的移除留下一条教训：**一个概念往往有多个读取入口，而它们各自的表现不同。**

我最初以为"删掉字段 + 删掉表单"就完事了，实际排查后发现 `planStatus` 有 **6 条读路径**，
而且**没有一条在排程逻辑里** —— 自动排程（`computeSchedule`）从来只读 `startDate` / `fractions`：

| # | 读路径 | 表现 |
|---|---|---|
| 1 | `normalize` 白名单 | 数据层（受原则 24 的 `keepExtra` 影响） |
| 2 | AI 别名表 `AI_ENUM_ALIAS` + `AI_FIELDS` | 导入链路（字段数 15→14） |
| 3 | 患者表单（新增/编辑） | 输入界面 |
| 4 | **在治页患者卡的显示分支** | ← **用户看到的"门控"其实是这条**：卡片判断 `planStatus !== '已通过'` 就用「流程：待计划」**顶掉**治疗进度 |
| 5 | 详情页 hero chip | 显示 |
| 6 | 待办理由 | 缺排程时误报「流程：xxx」而非「待排程」 |

**第 4 条是本次的关键**：用户说"要等流程状态推进后才出现排程"，**排程本身并没有被门控**，
是卡片的一个**显示分支**把进度条换成了「流程」二字，造成了"没排程"的错觉。
如果只删数据字段不删这个分支，用户看到的症状**一点都不会变**。

**所以删概念的检查表**：

1. `grep` 出该字段/概念在源码里的**每一处**出现，逐条判定是「数据」「显示」「判定」还是「文案」；
2. 对**显示分支**特别警惕 —— 它可以让一个不存在的门控"看起来存在"；
3. 删完后反过来问：**删掉的这些里，有没有哪个其实还在承担别的职责？**
   （本次保留了 `治疗进度` 卡片本身、`monthDone` 汇总 chip、`.cal-cell .tagline.done`
   样式 —— 它们和"流程"无关，只是恰好同处一段代码。）
4. 加**反向红线**断言，防止以后又加回来：
   ```js
   ok(cardHtml.indexOf('流程') < 0, '★★ 卡片不再出现「流程」字样');
   ok(detail.indexOf('治疗进度') >= 0, '★★ 但「治疗进度」卡片必须保留（删流程不能误删进度）');
   ```

---

### 原则 26：「排序」不等于「分组」—— 要"不混杂"必须产出分组结构

v0.18.0 用户要求：「排序时，先按病区再按床号，**不同病区不要混杂在一起**」。

原实现是 `list.slice().sort(cmp)` —— 它保证**有序**，但**不保证连续**。当两个病区
「序号相同、名字不同」（如 `放疗科一病区` 与 `一病区`）时，`cmp` 会把它们排在相邻位置，
但两组人的卡片**仍然交织在一起**。排序对了，用户看到的却还是"混着"。

**这是把"顺序"当成了"分组"** —— 两者是不同的契约：

| | 契约 | 用户看到 |
|---|---|---|
| 排序 | 元素两两有序 | 相邻却分不清边界 |
| **分组** | 同组**连续**、组间有序 | 清晰的段落 |

**正确做法：让排序函数返回分组结构，由渲染层插分隔标题。**

```js
/* 分桶（同组连续）→ 组内排序（床号自然序）→ 组间排序（病区自然序） */
function wardGroups(list) {
  var buckets = {}, order = [];
  list.forEach(function (p) {
    var w = String(p.ward || '').trim();
    if (!buckets[w]) { buckets[w] = []; order.push(w); }
    buckets[w].push(p);
  });
  /* 组内：床号自然序 → 姓名 */
  Object.keys(buckets).forEach(function (w) { buckets[w].sort(byBedThenName); });
  /* 组间：有病区的在前 → 病区序号 → 名字；空病区恒最后 */
  order.sort(byWardKey);
  return order.map(function (w) { return { ward: w, items: buckets[w] }; });
}
```

渲染层据此插**分段标题条**：

```js
return (groups || []).map(function (g) {
  var head = g.ward                                   /* 空病区组不写标题，不占地方 */
    ? '<div class="wardgroup"><span class="wt">' + esc(g.ward) + '</span>' +
      '<span class="wc">' + g.items.length + ' 位</span></div>'
    : '';
  return head + g.items.map(wardCardHtml).join('');
}).join('');
```

**两条配套约束：**

1. **空值组恒排最后**（空病区、空床号）—— 交班先看有床位的，例外情况不该插队。
2. **渲染层必须只有一处**：`renderWard()` 与搜索就地刷新的 `wardSearchLive()`
   必须调用**同一个** `wardGroups()`。此前两处各写一遍排序，任何口径改动都会漏改一处 ——
   这正是原则 25 那条「一个概念多条读路径」的老坑。v0.18.0 顺手合并成单一入口。

**测试要点**（`test-buttons.js` 第 17 组）：

- 断言**分组标题的文字序列**（`放疗科一病区|放疗科二病区`），不是只断言顺序；
- 断言**同病区卡片连续**（防混杂），这是"分组 vs 仅排序"的判别性断言；
- 断言**无病区组不渲染标题**（不占地方）。

---

## 八、常见维护任务速查

| 任务 | 位置 | 注意 |
|---|---|---|
| 加患者字段 | `normalize` 内的 `keepExtra(p, {...})` + 患者表单 | 记得同步 `test-compat.js` 契约 4 的 `must` 数组 |
| 改待办范围 | `buildTodo` | 会连带影响 `test-rules.js` / `test-boost-stop.js` 的断言，需同步改 |
| 改排程规则 | `computeSchedule` | 跑跨日期扫描；检查 4 条优先级规则 |
| 加内置节假日 | `BUILTIN_HOLIDAYS` | 由用户手工维护，见 §8.1 |
| 加 AI 服务商 | `AI_PROVIDERS` | 需实测浏览器直连可用 |
| 加动作按钮 | `bind()` 的 `acts` 对象 | 只加一行；UI 侧写 `data-act="xxx"` |
| 改同步协议 | `syncPayload` / `syncPull` | 必须保持双向兼容 |
| 加设置项 | `SETTINGS_KEYS` + `saveSettings()` 收口 | 别忘了在写入点调用收口 |

### 8.1 节假日数据：内置层到 2026 年，之后由**用户手工维护**

**内置数据（`BUILTIN_HOLIDAYS` / `BUILTIN_MAKEUPS`）覆盖 2025–2026 年。**
未覆盖的年份会自动降级为"周一~周五为工作日、周末休息"排程，并在日历与患者详情页弹橙色提示。

> 🔵 **2026-10-08 用户决定：不再跟国内置数据的年度更新，2027 年及以后由用户自己在设置里录入。**
>
> 因此本文档**不再有"11 月补数据"的待办**。若你（后来的维护者）看到旧版文档或旧笔记里有这条待办，
> 那是已作废的历史约定，**不要照着做** —— 用户会自己维护。

**为什么不需要改代码**：`coveredYears()`（`index.html`）计算的是
**内置年份 ∪ 用户覆盖层里出现过的年份**。用户只要在「设置 → 节假日管理」里
**录入任意一天某年的节假日，该年立刻被标记为"已覆盖"**，所有"该年暂无数据"的警告自动消失，
排程随之重算。这正是当初"内置层 + 用户覆盖层"两层设计的目的。

两层结构（改动时勿破坏）：

| 层 | 存储 | 说明 |
|---|---|---|
| 内置层 | 代码里的 `BUILTIN_HOLIDAYS` / `BUILTIN_MAKEUPS` | 只读，随版本发布 |
| 用户覆盖层 | `radiotherapy.holidays` / `radiotherapy.makeups` | 用户增删，升级不丢；删除记录为 `null`（否定性事实优先） |

`holidays()` / `makeups()` 用 `mergeLayer()` 合并两层；覆盖层里 `null` 表示"用户明确删除"，优先于内置值。

> ⚠️ **仍然不要提前推算未来年份的假期数据**。放假办法虽明确了原则，但具体调休上班日
> 只能以国办通知为准 —— 对放疗排程而言，**错误的假期数据比缺失危险得多**：
> 缺失会降级并提示，错误会静默排错。

---

## 九、速查卡

```bash
# 跑全部测试
cd dev-tools && for f in test-compat.js qa-audit.js $(ls test-*.js|grep -v compat); do node $f; done

# 兼容性门禁（最快的一道保险）
node test-compat.js

# 跨日期扫描（必须 bash）
bash dev-tools/scan-dates.sh

# 发布演练 / 正式发布
DRY_RUN=1 bash dev-tools/release.sh "消息"
bash dev-tools/release.sh "消息"

# 本地起服务（云同步需要安全上下文）
python3 -m http.server 8080
```

**核心函数速查**

| 想做什么 | 用哪个 |
|---|---|
| 算某患者的排程 | `computeSchedule(p)` → `[{date,fraction,done,...}]` |
| 剩余次数 | `remainCount(p)` |
| 结束日期 | `scheduleEnd(p)` |
| 某日要治疗吗 | `scheduleOn(p, date)` |
| 是否是节假日 | `holidays()` 结果里查键 |
| 是否在中断中 | `inPause(p, date)` |
| 真实随访列表 | `realFollowups(p)`（已过滤影子行） |
| 待办 | `buildTodo()` |
| 存数据 | `save()`（**唯一入口**） |
| 存设置 | `saveSettings()`（**唯一收口**） |
| 读设置 | `lsGet(key, default)` |

**绝对不要做的事**

1. 改 `LS_KEY` 或任何已有 localStorage 键名
2. 在 `normalize` 里删字段（用 `keepExtra` 保留）
3. 把 `radiotherapy.sync` / `radiotherapy.ai` 加进云同步（Token、密码、API Key 泄露）
4. 手工改 `sw.js` 的 `CACHE`（走 `release.sh`）
5. 手工 `git push` 发布（走 `release.sh`）
6. 遍历 `followupPlans` 不过滤 `TEMPLATE` 影子行
7. 引入构建工具或前端框架

---

## 十、文档维护

- 本文档随**架构级改动**更新；小改动只更新 `README.md`
- 每次发布后，如涉及设计决策变更，同步更新本文档对应原则的说明
- `HANDOVER.md`（同级目录）保留每次变更的**决策过程与踩坑记录**，本文档保留**稳定的结构与约束**

> 四份文档的分工：
> - `PROJECT-DOC.md`（本文）—— **结构、约束、原则**。给接手方理解"为什么这样设计"
> - `DECISIONS.md` —— **决策主题索引**：需求原文、用户选择、走过的弯路、未采纳方案、接手 checklist
> - `开发历史日志-2026-10-05.md`（上级目录）—— **项目起源 + v0.2.0~v0.9.0 开发记录**（前半生）
> - `README.md` —— **用户视角**的功能说明与日常维护命令
> - `HANDOVER.md`（上级目录）—— **v0.9.0 之后的版本变更记录**，按版本累积
>
> 需要查"这件事当初为什么这么定"时，优先看 `DECISIONS.md`；查具体版本改了什么看 `HANDOVER.md`；
> 查项目最初怎么来的看 `开发历史日志-2026-10-05.md`。
