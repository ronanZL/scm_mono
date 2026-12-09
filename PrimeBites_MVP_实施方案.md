# PrimeBites 前端＋Mock 交互 Demo 实施方案

- 版本：v1.7
- 更新日期：2026-12-01
- 当前交付：D0 本地交互 Demo，仅前端与 Mock 数据，不包含业务后端。
- 文件名沿用原实施方案路径；原 v1.2 完整 MVP 方案另存为 `PrimeBites_MVP_实施方案_v1.2_归档.md`，仅供后续规划，不作为本阶段验收范围。
- 本文是产品复刻的实施建议，不是 PrimeBites 内部架构说明。

## 1. 已确定的决策

1. 先实现可点击、可编辑、可追溯、跨页面联动的前端 Demo，用于评审业务流程和界面。
2. React + TypeScript Web，本地启动；不启动 NestJS、数据库、Worker，不要求 Docker 或 AWS。
3. CC FE Kit 组件 API 与 Booming Loyalty 页面布局、导航和视觉规范保持不变，详见第 6–7 节。旧 GitHub 参考平台继续废止。
4. 美国单店、中英双语、USD；门店固定，不开发集团、区域、多门店切换。
5. 使用固定的演示身份和合成数据；不实现真实登录、密码校验、权限系统或现有 SSO。界面明确标注“演示数据 / Demo data”。
6. MenuSifu POS 的正式集成方向仍为 MenuSifu Open-API；本阶段只模拟连接及同步，不调用上游接口。
7. AI 不列入 Demo 必交付范围，不放置不可用菜单。后续如增加脚本化问答，必须标注“预设演示回答”。
8. 后续真实 MVP 服务端仍采用 TypeScript + NestJS；真实独立测试账号、Open-API、持久化与任务处理届时实现。

### 1.1 参考资料

- 组件规范：https://cc-fe-kit-doc.menusifudev.com/components/button
- 弹窗规范：https://cc-fe-kit-doc.menusifudev.com/components/modal
- 筛选组件：https://cc-fe-kit-doc.menusifudev.com/components/select-filter
- 分隔面板：https://cc-fe-kit-doc.menusifudev.com/components/splitter
- 唯一页面布局/导航/视觉组合参考：https://cloud.menusifucloudqa.com/booming-loyalty/business-overview
- 列表参考：https://cloud.menusifucloudqa.com/booming-loyalty/member
- 设置参考：https://cloud.menusifucloudqa.com/booming-loyalty/member-settings
- 分析参考：https://cloud.menusifucloudqa.com/booming-loyalty/customer-analysis
- Figma Foundation：https://www.figma.com/design/AHW1zcbRdWu3vPpla9gPf6/文件1-Foundation?node-id=382-9 （基础颜色与部分组件设计参考，截图版本和代码 token 的一致性仍待核实）
- 产品定位：https://www.primebites.me/
- 产品更新记录：https://apps.apple.com/us/app/primebites-for-restaurants/id6761014675
- 交易状态参考：https://plaid.com/docs/transactions/transactions-data/
- 后续 MVP 发票识别候选（Demo 不接入）：https://docs.aws.amazon.com/textract/latest/APIReference/API_AnalyzeExpense.html

2026-11-30 已通过本地 Chrome 核查 CC FE Kit、Figma Foundation 和新的 Booming Loyalty 平台。旧 UI 参考已废止；新版浏览范围和实测参数见第 7 节。未提交表单、启用服务或修改业务配置，最后恢复经营概览。

## 2. Demo 目标与范围边界

Demo 要验证：老板能否理解经营指标，能否找到待办并完成审核，修改后各页面数据是否一致，关键数字是否能追溯到来源。它验证交互与模拟数据闭环，不验证真实数据接入闭环、OCR 准确率、生产权限或后台可靠性。

当前只保留 Owner 演示身份，无需登录即可进入固定测试门店；侧栏显示演示账号名称。这不是正式认证，后续不能沿用为真实登录方案。

| 保留 | 暂缓至真实 MVP |
| --- | --- |
| 7 个核心页面、筛选/搜索/分页、详情与表单 | 独立供应商管理、分类规则管理、成员/权限管理 |
| 预设发票样本、模拟识别、字段修改、审核 | 真实 OCR、持久化原件、邮件收票、手机拍照专项适配 |
| 流水分类、金额拆分、付款关联 | 真实银行连接、CSV 上传映射与批量导入 |
| 同步成功/部分成功/失败/重试模拟 | MenuSifu Open-API 授权、真实分页抓取与后台调度 |
| 指标计算、来源下钻、摘要版本 | 完整会计账簿、库存、配方、预测、AI 服务 |
| 本地保存演示修改、一键重置 | 数据库、备份恢复、服务端审计、AWS 和 SSO |

## 3. 功能优先级

| 编号 | 必做能力 | 完成定义 |
| --- | --- | --- |
| D01 | 外壳与双语 | Booming 风格侧栏、二级导航、路由、语言切换和演示标识 |
| D02 | 经营概览 | 净销售、已审核采购、人工、现金净流量、趋势、完整性、待办 |
| D03 | 发票流程 | 示例上传→模拟处理→待审核→字段修改→通过审核→采购联动 |
| D04 | 流水处理 | 搜索筛选、分类、拆分、关联发票，金额约束与反馈 |
| D05 | 成本分析 | 已审核采购按供应商/类别统计，图表下钻至来源 |
| D06 | 模拟 POS 同步 | 模拟连接、成功/失败/部分成功、记录、重试及去重 |
| D07 | 每日摘要 | 根据当前数据生成指标和阈值发现，来源跳转，旧版保留 |
| D08 | 演示控制 | 场景切换、固定数据、重置、刷新恢复与错误注入 |

先完成正常流程，再补失败和恢复路径；七页均在本阶段验收。高级列配置、复杂动画、AI 和独立设置页不作为交付前提。

## 4. 指标口径与数据联动

### 4.1 固定演示口径

固定演示业务日期为 2026-12-01，门店时区 America/New_York，营业日边界暂定当地 00:00、周一为周起始日。页面标明演示日期，不随电脑日期漂移。提供至少 60 天连续样本，以支持日/周/月及同长度前期比较；超出覆盖范围显示不完整。

| 指标 | Demo 计算口径 |
| --- | --- |
| 净销售 | 订单商品原价合计减折扣、减退款；税和小费另列，取消单不计；退款按退款发生营业日归属 |
| 已审核采购 | 所选单据日期内 APPROVED 发票减已审核信用单；Demo 按行金额含税分配汇总 |
| 人工成本/率 | 独立模拟人工日数据；成本/净销售；缺失显示缺失，分母为零显示不可计算 |
| 采购销售比 | 已审核采购/净销售；不得称为实际耗用率或利润率 |
| 现金净流量 | 所选入账日期内 posted 流水流入减流出；内部转账排除，pending 单列 |
| 银行余额 | 不提供“真实当前余额”；Demo 无完整期初余额与覆盖证明 |

采购与付款分别统计，关联发票不会再产生采购成本。POS 收入与银行到账不强制相等。所有金额以两位小数字符串跨接口传递；领域层转安全整数美分计算并校验安全范围，不用浮点小数直接累计。退款/信用单类型与正负号归一化后只扣减一次。发票 Demo 直接编辑行金额，不实现复杂税引擎；行金额合计必须等于总额。

### 4.2 单一数据源与刷新规则

所有页面从同一个 Mock Store 读取，图表、卡片与明细共用纯计算函数，禁止各页独立写死数值。业务写操作经统一异步 API 提交；成功时原子更新 Store、递增 dataRevision，并使相关查询失效。失败不写入数据，表单保留输入；取消不生效。

日期区间和成本维度可写入 URL，明细下钻必须携带同一日期、类别/供应商与审核状态。列表自身搜索/分页独立保存，筛选变化重置页码，返回列表恢复筛选。中英切换只改变展示，不重置数据或筛选。

### 4.3 必须贯通的演示场景

| 操作 | 数据变化 | 页面联动与验收 |
| --- | --- | --- |
| 审核样例发票 INV-DEMO-001，日期 2026-12-01，总额 $500 | NEEDS_REVIEW→APPROVED，记录本地操作历史 | 当日采购增加 $500、待审核减 1、成本供应商/类别增 $500；重复提交不再增加 |
| 修改已入账支出 TX-DEMO-001 的分类，或拆为 $300 食材＋$200 包材 | allocation 合计保持 $500 | 流水分类汇总变化；现金净流量不变；采购分析不变，因为采购来自发票 |
| 将上述付款关联已审核发票 | 新增 paymentAllocation，展示已关联/未分配金额 | 双向来源跳转；采购和现金均不重复增加；关联总额不得超出两侧可用金额 |
| 模拟同步固定批次 | 成功写入订单/退款，重算日销售 | 概览销售、趋势、来源明细、完整性更新；同一外部 ID 和版本重试不重复累计 |
| 生成或重新生成每日摘要 | 保存当日快照、来源 ID、dataRevision 和版本 | 新版数字与当日概览一致；旧版不被覆盖，数据变更后提示“有更新，可重新生成” |

部分同步只提交已成功分片并标注范围；重试仅补缺失分片。总失败不改变销售数据。人工样本独立标注“模拟数据”，不得暗示 Open-API 已提供人工接口。

摘要来源打开当前明细时，若版本不同，提示“当前数据已变化”，同时保留旧摘要数字。成本图表只下钻已审核发票；现金分类汇总只下钻流水，避免混淆口径。

## 5. 页面范围与交互设计

### 5.1 导航

沿用 Booming 左侧固定门店、可折叠主导航和可返回二级目录，右侧页面级工具栏；不增加固定全局顶部栏。导航为：

- 经营概览：概览、每日摘要。
- 发票与采购：发票列表、成本分析；审核详情从列表进入。
- 资金流水：流水列表。
- 数据连接：MenuSifu 模拟连接与同步记录。

侧栏底部提供中英切换、演示身份和演示控制入口。门店仅展示，不提供无效多店切换。销售与人工明细通过概览抽屉查看，不新增独立页面；供应商选择使用预置字典，不做独立管理页。

### 5.2 七个核心页面

| 页面 / 路由 | 必做内容与操作 | 数据来源/关联 |
| --- | --- | --- |
| 经营概览 /dashboard | 日期筛选、4 类指标、趋势、完整性、待办、销售/人工明细抽屉、摘要入口 | orders、laborDaily、invoices、transactions；下钻保留日期 |
| 发票列表 /invoices | 搜索、供应商/状态/日期筛选、分页、示例上传、处理状态、打开详情 | documents、invoices、vendors |
| 发票审核 /invoices/:id | Splitter 原件与字段、行项目金额/分类、校验、保存草稿、审核、操作历史 | invoice、lines、document；通过后刷新采购及待办 |
| 资金流水 /transactions | 日期/类别/入账状态筛选、搜索、分页、详情抽屉、分类/拆分弹窗、关联发票 | transactions、allocations、paymentAllocations |
| 成本分析 /costs | 日期、类别/供应商维度、采购趋势、分类构成、来源明细 | 仅 APPROVED 发票/信用单及行项目 |
| 数据连接 /connections | 固定门店、模拟连接状态、手动同步、进度、错误、重试、同步历史 | connection、syncRuns、预置同步批次 |
| 每日摘要 /digests | 日期/版本、生成/更新、指标、规则型发现、待办、来源链接 | 当前聚合生成快照，不调用 LLM |

上传为发票列表内弹窗，不另建路由。默认选用随项目打包的图片/PDF 样例，模拟识别必须可见标注。用户选择本地图片/PDF 时只做浏览器内预览和人工录入，不声称识别了该文件；刷新后需重新选择该本地文件，字段可保留。文件内容不写入 localStorage。

Demo 中已审核发票只读，修订/作废流程后置。待审核发票支持修改及草稿恢复。摘要按单日生成；概览选择多日时不得直接拿当日摘要对比全周期总数。

### 5.3 状态与演示控制

所有列表有加载、首次空、筛选无结果和错误；指标有缺失、真实零、部分数据三种独立表现。连接覆盖未连接、连接中、已连接、同步中、部分成功、失败和成功。演示控制面板提供“标准数据、空数据、人工缺失、下次同步失败、下次同步部分成功、下次保存失败、一键重置”。

场景可重复运行，延迟固定可控，不随机制造错误。切换全量场景或重置前提示会丢失当前演示修改；仅注入下一次错误不会清空已有数据。重置恢复种子数据并清除派生缓存、摘要新版本和操作历史；语言偏好可保留。

## 6. 组件规范：CC FE Kit 为实现基线

### 6.1 已核实事实与未核实信息

- 文档站显示 v0.0.5；这只是站点显示版本，不直接视为 npm 包可安装版本。
- Button 基于 antd Button；源码透传原生 props，添加 data-ui="Button"，额外支持 type="soft"。
- 示例使用 React、TypeScript、@ant-design/icons；样式使用 Less Modules 与共享 theme/tokens/variables.less。
- Modal 基于 antd Modal，但其关闭和底部操作 API 有定制，不能照搬原生 Modal 用法。
- Guide 目前只有示例占位文本，未提供可执行的安装说明。
- npm 包名、私有 registry、鉴权方式、发布版本、导出路径、React/antd peer dependencies、全局主题入口尚未核实。

实施第 0 阶段完成包接入验证，锁定版本和 lockfile。本文不编造安装命令。拿到组件源或正式发布包后，先做 Button、Modal、表单、列表样板页，再开发业务页面。

### 6.2 Button 使用规范

已核实的类型：primary、default、dashed、text、link、soft；尺寸支持 small、默认、large；示例包含 danger 与 icon。

项目约定：
- primary：页面或弹窗的核心提交操作，例如“上传发票”“审核通过”。
- default：取消、返回和普通次要操作。
- soft：温和强调的辅助操作，例如“预览影响”；使用组件自带 token，不手写相似按钮。
- text/link：表格行操作和明细跳转；跳转保留正确链接语义。
- dashed：新增可重复条目等辅助操作。
- danger：删除/断开等危险语义；不得用普通红色边框装饰正常操作。
- 同一操作区域尽量只有一个 primary；异步操作绑定 loading/disabled，Demo 的 Mock 命令层同时保证幂等；后续真实后端独立实现幂等。
- 图标采用配套 @ant-design/icons；纯图标按钮补充可访问名称。

源码确认 soft 状态引用 Button-colorPrimaryBgSoft、Button-colorPrimaryHoverSoft、Button-colorPrimaryActiveSoft 以及品牌文字色 token。不得用局部 CSS 破坏 hover、active、disabled、danger 状态。

### 6.3 Modal 使用规范

已核实 API：
- title：必填字符串。
- onClose：必填关闭回调；不是原生 onCancel。
- onConfirm、confirmText、confirmDisabled、showConfirm。
- subtitle、height、extraRight、fullScreen、animation。
- open、width；文档默认 width 为 800。
- 原生 onCancel、footer、title 被定制接口替代，不能默认原生兼容。

项目用法：
- 分类、拆分、规则编辑用 Modal；小屏使用 fullScreen。
- confirmText 明确行为，例如“应用到 23 笔流水”，不只写“确定”。
- 表单校验失败或提交中禁止重复确认；提交成功后关闭，失败保留内容。
- 取消与未保存修改提示由业务层管理；焦点进入/恢复、键盘关闭行为纳入测试。
- confirmLoading 等未在本次文档核验中确认的属性，不直接假定存在；接入时查类型定义。

### 6.4 其他组件的映射

| 场景 | 指定组件 / 处理方式 |
| --- | --- |
| 搜索 | SearchInput |
| 列表筛选 | SelectFilter，已看到单选、多选、受控、禁用及带搜索示例 |
| 表单选择 | Select / Cascader / AutoComplete，按实际需要使用 |
| 日期 | DatePicker |
| 数量金额输入 | InputNumber；提交前保持精确金额字符串并在 Mock 领域层校验；后续服务端独立校验 |
| 状态和风险说明 | Tag、Alert、Tooltip |
| 空状态 | Empty |
| 操作反馈 | Message |
| 确认操作 | Confirm；具体 API 在实现时读取对应文档 |
| 发票原件 | Image；PDF 需要独立预览适配 |
| 双栏审核 | Splitter，已确认可调尺寸、垂直、折叠、延迟渲染能力 |
| 通用布局 | Flex |
| 文本 | Text |
| 前端条件显示 | WithHidden，仅用于展示 |

本次文档目录未见 Table、Form、Pagination、Upload、Chart 的独立条目。不能把它们描述为已验证的 Kit 组件。接入时检查正式包导出；确实缺失时，优先使用与 Kit 兼容版本的 antd 能力，经 src/ui 统一适配（后续可提取为 packages/ui）。图表单独选型并匹配同一主题。禁止每个页面自行引入另一套 UI 系统。

## 7. UI 风格规范：Booming Loyalty 为唯一页面参考

### 7.1 参考优先级与边界

- 基础组件 API 和交互状态：按 CC FE Kit 文档与实际包实现。
- 页面整体布局、导航结构和视觉组合：按本节新的 Booming Loyalty 参考。
- Foundation：提供基础颜色及部分组件设计线索；已看到的 token 表有图片截图和版本差异，未经核实不覆盖已确定的组件实现。
- 此前 GitHub 平台的顶部工具栏、1152px 内容上限、DM Sans 字体、旧卡片参数不再作为要求。
- 新平台内部存在样式差异。以会员列表、营销活动、会员设置、顾客分析等较新页面为基准；精准营销和自动化营销中的紧凑表单仅参考功能组织，不混入另一套控件尺寸。

### 7.2 已访问页面及观察结果

以下路由均相对于 https://cloud.menusifucloudqa.com/booming-loyalty 。覆盖所有可见一级模块的主要子页面；不是对每个业务配置弹窗和有数据详情页的穷尽检查。

| 模块 | 页面 | 实际观察 |
| --- | --- | --- |
| 经营概览 | /business-overview | 标题说明、未初始化引导、蓝色 CTA、柔和渐变背景、彩色能力卡片轮播 |
| 支付顾客识别 | /customer-analysis | 时间/门店胶囊筛选、四列指标概况、两列图表卡、更新时间、空数据 |
| 支付顾客识别 | /payment-customer-settings | 说明标题、启用服务引导；未点击启用 |
| 会员管理 | /member | 字段选择+搜索、右上主按钮、筛选/重置/配置列、宽表格与空状态 |
| 会员管理 | /member-tags | 标题、搜索、新建、标签空状态 |
| 会员计划 | /member-settings | 页签、右上保存、分组表单、中英文并列字段、右侧手机预览 |
| 会员计划 | /levels、/points | 启用引导；未开启服务，无法核实启用后的完整设置 |
| 权益会员 | /paidMembership、/paidMembershipCard、/priceMember | 搜索/日期/状态筛选、右上操作、列表及统计条数 |
| 卡券管理 | /coupons、/member-coupons | 模板列表、券记录、禁用批量操作、筛选、列配置、宽表格 |
| 卡券管理 | /offer-settings、/offer-claims | 券包列表与发放明细；首次加载异常，重新加载后核实成功 |
| 卡券管理 | /gift-card | 售卖规则/报表页签、顶部保存、白色分组卡、开关与面额输入；本次查看售卖规则 |
| 营销管理 | /manual-marketing、/automated-marketing | 紧凑标签表单筛选、查询/重置、列表；与新版列表视觉不完全一致 |
| 营销管理 | /marketing | 新版搜索/筛选/表格；打开新增类型弹窗，看到 3×3 彩色场景卡，随后关闭 |
| 营销管理 | /advertisements | 搜索、状态/类型/页面筛选、主操作、空状态和分页 |

当前账号大多数列表为空，因此未验证有数据行的悬浮态、行详情和真实图表绘制。曾出现页面错误状态延续到其他路由，刷新后恢复，不能将其认定为各模块都不可用。全程未保存、创建、发送营销、购买、上传或改变业务设置。

### 7.3 外壳与导航

- 左侧约 236px 固定导航，背景与整体浅灰一致。
- 左上门店图标+门店标识，旁边可收起导航。
- 一级目录为图标+名称+右箭头；点击进入模块后，侧栏显示返回箭头、模块名和子页面。
- 二级目录选中态为灰色圆角底+品牌蓝文字，不额外增加顶部标签导航。
- 侧栏底部语言入口、品牌标识；MVP 可在此补测试账号入口（项目设计，不是实测原站功能）。
- 右侧使用剩余宽度，内容区纵向滚动；不套旧方案固定 1152px 上限。
- 主操作属于页面工具栏；列表可直接以搜索/操作栏起始，分析页显示标题和副说明，设置页显示页签和保存操作。

### 7.4 页面模板及 Demo 映射

| 模板 | 参考 | Demo 应用 |
| --- | --- | --- |
| 初始化引导 | 经营概览、等级/积分启用页 | 模拟连接 MenuSifu、首张示例发票；不实际连接 Open-API |
| 数据概览 | 顾客分析 | 销售、采购、人工、现金指标及数据完整性 |
| 标准列表 | 会员列表、营销活动 | 发票、流水、连接页内同步记录；供应商和分类规则独立页暂缓 |
| 设置表单 | 会员设置、礼品卡售卖规则 | 连接状态、固定门店资料、演示场景设置 |
| 双栏工作区 | 会员设置的编辑+预览结构 | 发票原件与审核字段；仍使用 Splitter |
| 场景选择弹窗 | 新增营销活动 3×3 卡片 | 仅在确有多种导入来源时使用，不为装饰强加步骤 |

列表布局：第一行左侧搜索、右侧主操作；第二行筛选胶囊、更多筛选、重置，必要时列设置靠右；下方白色表格、轻分割线、底部总条数/分页。空状态置于表格内容区，不用零指标冒充空列表。

设置布局：顶部页签与保存；下方白色圆角分组卡，标题、辅助说明、字段；适合时使用左右栏，中英文内容字段并列。这里只对业务确需双语保存的字段并列，不能把所有用户输入强制做成两份。

渐变和插画仅用于初始化引导、概况摘要、场景卡；普通账单/流水列表保持清晰白底，避免影响数值读取。菜单和图标统一使用 Kit 配套能力。

### 7.5 当前实测参数

以下为当前桌面浏览器约 1527×819 CSS 视口下的计算样式，数值已四舍五入；不是全部断点的设计原始值。

| 项目 | 实测值 |
| --- | --- |
| 侧栏 | 宽约 236px，padding 16px 12px，背景 #F0F1F2 |
| 侧栏子项 | 高约 48px，左右 padding 12px，圆角 12px，文字 16px |
| 选中项 | 背景 rgba(0,0,0,.06)，文字 #1677FF |
| 普通导航文字 | #1F1F1F |
| 右侧 main | padding 8px 8px 8px 0 |
| 新版列表内容容器 | 白底，圆角 16px，padding 24px，填满剩余可用宽度 |
| 设置分组卡 | 白底，圆角 16px，padding 24px |
| 新版主按钮 | 高约 48px，圆角 12px，左右 padding 16px，16px 字体，#1677FF 白字 |
| 胶囊筛选 | 高约 48px，圆角 99px，padding 0 12px，14px 字体，背景 rgba(0,0,0,.08) |
| 重置操作 | 无填充，16px 文字，约 48px 高 |
| 表头 | 白底，约 48px 高，左右 padding 12px，14px 字体，下边线 #D9D9D9 |
| 默认字体 | -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica Neue, Arial, Noto Sans, sans-serif |
| 默认正文 | 14px，rgba(0,0,0,.88) |
| 设置分组标题 | 16px，#1F1F1F，部分使用蓝色短竖线强调 |

精准/自动化营销页观察到 32px 高、6px 圆角的紧凑按钮，不作为新版页面默认尺寸。组件实际尺寸通过 Kit 主题配置/支持的 size 映射，不能逐页用强制 CSS 覆盖交互状态。

### 7.6 本项目拟定的响应式和验收

以下为项目约定，未在参考站移动端实测：
- >=1200px：236px 侧栏、概览多列、图表两列、审核双栏。
- 768–1199px：可收起导航，概览两列，宽表格横向滚动。
- <768px：抽屉导航、工具栏换行、卡片单列、Modal 全屏，审核原件/字段切换。
- 保留系统字体和中文回退字体；首版浅色主题；不得增加无效深色切换。
- 数字与金额右对齐并统一币种；空、错误、部分数据、未接入均有可区分状态。
- i18n 必须完整，不能照搬参考站中 All Filters/Reset 与中文混用的文案。
- 焦点、键盘操作、保存防重复、表单错误、返回后筛选保持均需验收。

样板页：
1. 经营概览：新外壳+轻渐变概况+指标/完整性+待办。
2. 发票列表：白色大圆角容器+搜索/筛选+主操作+金额表格。
3. 发票审核：设置式分组卡+Splitter 原件对照+明确审核操作。
4. 连接页：白色分组卡+模拟连接操作+同步记录；不额外开发门店设置独立页。

验收视口 1440×900、1280×800、390×844。检查侧栏、按钮/筛选尺寸、表格、圆角、主题、错误/空状态、中英布局与可访问性。参考平台没有核实的交互，以 CC FE Kit 和 MVP 可用性要求补齐。

## 8. Demo 核心数据模型与样本

无需数据库建表；以下为 TypeScript 类型和 Mock Store 集合。各业务记录保留 locationId 和稳定 ID，避免把门店名称当关系键。单店不实现租户系统。

| 模型 | 最小字段 |
| --- | --- |
| DemoMeta | schemaVersion、seedVersion、demoDate、dataRevision、scenario |
| Location | id、name、currency、timezone、businessDayStart、weekStart |
| DemoIdentity | id、displayName、role=Owner；纯展示，无令牌或密码 |
| Vendor / Category | id、nameZh、nameEn；预置字典 |
| Document | id、sampleAssetPath、mime、status、isSample；本地预览地址仅会话内保存 |
| Invoice / InvoiceLine | id、vendorId、documentId、number、date、type、status、total、version；行含 amount、categoryId |
| Order / Refund | externalId、version、businessDate、status、gross、discount、tax、tip；退款关联原订单 |
| LaborDaily | businessDate、hours、cost、completeness、source=mock |
| Transaction | id、accountId、date、amount、description、status、isTransfer |
| TransactionAllocation | id、transactionId、categoryId、amount |
| PaymentAllocation | id、transactionId、invoiceId、amount |
| Connection / SyncRun | provider=menusifu、status；runId、batchId、range、status、attempt、成功分片/记录数、error |
| Digest / Finding | date、version、dataRevision、snapshot、ruleId、sourceIds、sourceVersions |
| DemoEvent | id、time、entityId、action、before、after；仅本地演示历史 |

种子数据建议：1 门店、5 供应商、8 类别、60 天订单和人工、20 张发票（包含待审核/失败/已审核/信用单）、80 笔流水（含 pending、转账、未分类、拆分）、3 个固定同步批次。数据量用于演示分页与图表，不代表性能目标。所有样本使用虚构商户、账号和原件，关键 ID 与金额固定，并附可手算的预期结果清单。

关系与约束：
- 发票→供应商/原件/行项目；流水→分类拆分/发票付款分配；图表和摘要保留来源 ID。
- 拆分金额合计必须等于该支出金额，付款分配不得超额；Demo 只允许支出关联普通采购发票。
- 审核提交携带 version，模拟过期版本冲突；禁止重复审核和双击重复提交。
- 外部订单按 provider＋locationId＋externalId 去重，较新 version 更新而非累加旧版本。
- 发票 UPLOADED→PROCESSING→NEEDS_REVIEW→APPROVED；FAILED 可重试。同步 QUEUED→RUNNING→SUCCEEDED/PARTIAL/FAILED。
- 刷新中断的处理任务标记 INTERRUPTED 并提供重试，不伪装成浏览器关闭后仍在后台运行。

## 9. 前端与 Mock 技术方案

### 9.1 架构

页面 → 统一查询/命令接口 → MockTransport → Mock Store＋领域计算 → 聚合结果。

后续以 HttpTransport 替换 MockTransport，再接入 TypeScript/NestJS；页面不直接读写种子 JSON、localStorage 或上游 Open-API。当前只实现 MockTransport，不为预留能力提前搭建后端。

| 层次 | 当前实现 |
| --- | --- |
| 应用 | React + TypeScript + Vite；兼容版本以 Kit peer dependencies 为准 |
| 组件 | CC FE Kit；统一 src/ui 入口与主题适配，保持第 6–7 节规范 |
| 路由 | React Router；7 页路由，筛选参数可分享/恢复 |
| 查询 | 统一 Query 层，写成功后按依赖刷新；不在多个页面维护相同业务副本 |
| Mock | TypeScript 异步请求处理器＋固定延迟/错误注入；无需独立 Mock HTTP 服务 |
| 数据 | 内存 Store 为运行源，localStorage 保存版本化业务快照与偏好 |
| 国际化 | zh-CN / en-US 文案字典，日期/金额按 locale 展示，USD 和门店时区不变 |
| 图表 | 统一 ChartAdapter，视觉遵循现有 token；库与版本在基础接入阶段验证后锁定 |
| 测试 | 领域计算单元测试＋关键联动 E2E；工具版本与现有依赖兼容后锁定 |
| 运行 | 本地开发服务器绑定回环地址；无 API/Worker/数据库/Docker/AWS 依赖 |

项目目录建议：

~~~text
src/
  app/                 # 外壳、路由、providers
  features/            # dashboard/invoices/transactions/costs/connections/digests
  ui/                  # Kit 统一入口、主题、必要的缺失组件适配
  api/                 # DTO、接口、MockTransport、未来 HttpTransport 接口
  domain/              # 金额、日期、校验、指标、摘要规则
  mocks/               # seed、store、handlers、scenario、版本化持久化
  i18n/                # 中英文文案
public/demo-assets/    # 虚构发票图片/PDF
tests/                 # 领域及关键流程测试
docs/                  # 启动、场景演示、指标字典与契约
~~~

### 9.2 最小接口契约

使用 TypeScript DTO 定义页面所需契约；这些是本地异步接口和未来 HTTP 路径建议，不宣称与 MenuSifu Open-API 一致。

| 能力 | 建议契约 |
| --- | --- |
| 门店/概览 | getLocation、getMetrics(range)、getSalesDetails(range)、getLaborDetails(range) |
| 发票 | listInvoices(filter)、getInvoice(id)、createSampleInvoice、saveInvoice(id, version)、approveInvoice(id, version) |
| 流水 | listTransactions(filter)、allocateTransaction、linkInvoicePayment |
| 采购 | getPurchaseBreakdown(range, dimension)、getPurchaseSources(filter) |
| 连接 | getConnection、simulateConnect、startSync(batchId)、retrySync(runId)、listSyncRuns |
| 摘要 | listDigests(date)、generateDigest(date)、getDigest(date, version) |
| 演示 | setScenario、injectNextFailure、resetDemo |

列表返回 items、total、page、pageSize；排序和过滤使用白名单。金额字符串，时刻 ISO 8601，营业日 YYYY-MM-DD。错误统一 code、messageKey、fieldErrors、requestId；业务错误码至少包含 VALIDATION_ERROR、VERSION_CONFLICT、SYNC_FAILED。关键命令携带操作 ID 并模拟幂等。页面不依赖 HTTP 状态或某个 Mock 工具的内部格式。

### 9.3 本地持久化与边界

业务快照使用独立命名空间及 schemaVersion；版本不兼容或解析损坏时提示重置，不静默混用旧数据。存储配额/写入失败时切换会话模式并提示刷新会丢失修改。单浏览器标签页为支持范围，不实现多用户或多标签实时协作。

仅存合成业务数据、偏好和演示历史，不存真实凭据、银行信息、上传文件二进制。示例原件随项目打包；自选文件使用会话 Object URL 并及时释放。可设置允许 MIME 与大小，但浏览器校验不代表未来服务端文件安全检查。

不调用真实 Open-API、OCR、银行或 LLM；不把密钥放入 Vite 环境变量或前端包。Kit 私有包安装可能需要开发环境的 registry 访问，这不属于业务服务接入。

## 10. 分阶段开发计划

估算为 1 名前端主开发、产品/设计和测试兼职，约 10–13 个工作日；前提是 Kit 正式包/源码与访问权限可用，范围按本方案冻结。估算不含等待组件权限或新增需求时间。已于 2026-12-01 开始实现，首个增量为基础框架与发票审核闭环，进度见第 14 节。

| 阶段 | 工作量 | 交付内容 | 退出标准 |
| --- | --- | --- | --- |
| D0-0 基线与组件接入 | 1–2 天 | Kit 版本/导出核实、主题映射、Button/Modal/表单/列表样板、指标字典与种子预期值 | 正式组件可运行，4 类样板设计确认，无依赖冲突 |
| D0-1 外壳与数据底座 | 2 天 | 导航/路由/双语、DTO、Store、MockTransport、精确金额计算、持久化/重置 | 七页可导航，同一数据源，刷新和重置行为确定 |
| D0-2 发票闭环 | 2–3 天 | 列表、样例上传、模拟处理、原件审核、采购与待办联动 | $500 样例审核只计一次，校验/保存失败可恢复 |
| D0-3 流水与成本 | 2 天 | 分类/拆分/关联、成本趋势和来源下钻、概览指标完善 | 拆分守恒、关联不重复计成本、来源合计一致 |
| D0-4 同步与摘要 | 2 天 | 同步场景、去重/重试/部分状态、摘要规则及版本 | 重放不重复、摘要标记过期、三条核心流程贯通 |
| D0-5 验收与交付 | 1–2 天 | 三视口、中英、键盘、异常路径、构建、启动与演示脚本 | 第 11 节通过，可按文档重复演示 |

开发顺序先数据契约与组件样板，再完成发票主线，之后补流水、同步和摘要；避免先做七张互不联动的静态页面。每阶段交付可运行结果及对应样例，不以页面截图代替交互验收。

交付物：前端源码与 lockfile、本地启动/构建说明、Mock 数据和重置方法、场景演示脚本、指标字典/DTO、验收记录。本地运行不要求业务服务凭据；依赖安装所需 Kit 权限单独说明。

## 11. Demo 验收清单

### 11.1 可重复业务演示

1. 标准场景重置后，记录 2026-12-01 的采购和待办；审核 INV-DEMO-001 后采购恰增 $500、待办减 1，成本下钻合计一致，刷新仍保持。
2. 把 TX-DEMO-001 拆为 $300＋$200；不等于 $500 时阻止保存；成功后分类汇总更新而现金/采购总额不变。关联发票后不再增加成本。
3. 同步固定 POS 批次后，概览与销售明细一致；重试同一批次不重复统计；失败不写入、部分同步标明缺失，重试补齐。
4. 生成当日摘要，指标与相同日期概览一致；修改数据后旧摘要不变并提示更新，重生成新增版本，来源可定位。
5. 切换中文/英文不丢数据；搜索筛选分页、下钻返回、刷新恢复、一键重置都符合约定。
6. 空数据、缺人工、真实零、保存失败、同步失败和处理中刷新均可主动复现。

### 11.2 UI、组件与工程

- 遵循第 6–7 节，真实使用 Kit；不得用视觉相似的自制组件宣称已接入。
- 1440×900、1280×800、390×844 验收导航、表格、审核与弹窗；金额右对齐，双语无溢出。
- Button/Modal 使用已核实 API；loading/disabled、错误保留输入、键盘与焦点行为可用。
- TypeScript 检查、lint、生产构建通过；领域测试验证金额守恒、审批/同步幂等、退款与信用单、日期过滤和指标来源一致。
- E2E 至少覆盖上述发票、流水、同步到摘要主线；不要求无意义的静态组件全覆盖。
- 除本地静态资源外，无真实业务接口请求；无后端、数据库或外部业务密钥即可演示。

Demo 不以真实同步率、OCR 准确率、生产性能、安全认证或真实用户留存为验收项；这些仍属于后续 MVP。

## 12. 启动前核实与后续衔接

| 项目 | 当前处理 |
| --- | --- |
| CC FE Kit 包名、registry、版本、导出、peer dependencies | 仍需获取并验证，是正式组件接入前提；可先完成 DTO、种子和领域逻辑，不擅自换组件库 |
| Table/Form/Upload/Chart 缺失能力 | 查正式导出，确实缺失时按第 6 节统一适配 |
| UI 基线 | 保留 Booming 新版页面规范；未实测的移动端按项目断点验收 |
| MenuSifu Open-API 文档、权限、真实样本 | 不阻塞 Demo；接入真实 MVP 前核实，Mock 字段不可视为上游已支持 |
| 独立测试账号、SSO、AWS | Demo 仅演示身份；真实账号延后，SSO/AWS 仍不属于后续本地 MVP 初期要求 |
| AI、OCR | Demo 无真实服务依赖；AI 不阻塞；识别预设必须明确标注 |

Demo 验收后再启动真实 MVP：
1. 验证 MenuSifu Open-API 数据契约、授权与指标覆盖，保留现有前端 DTO，服务端连接器转换上游数据。
2. 实现 TypeScript + NestJS、本地 PostgreSQL/Prisma、真实独立测试账号及权限、文件存储和持久化任务。
3. 接通真实数据与审核流程，通过 HttpTransport 替换 MockTransport；服务端重做金额校验、权限、幂等和事务，不能依赖浏览器校验。
4. 增加真实 CSV、OCR 评测及缺失管理能力；AI 单独评估。云部署和 SSO 按后续明确需求安排。

上述阶段重新评估工作量。归档 v1.2 中的完整 MVP 计划仅供参考，不与本次 10–13 天 Demo 估算混用。

## 13. 版本变更记录

- v1.0：确定完整 MVP 功能、页面、数据模型与阶段计划。
- v1.1：指定 TypeScript/NestJS 和 CC FE Kit，补充组件与实施规范。
- v1.2：UI 改为 Booming Loyalty QA；确定 MenuSifu Open-API、美国单店双语、本地运行、独立账号、无 AWS/SSO。
- v1.3（2026-12-01）：当前交付改为前端＋Mock 交互 Demo；保留组件与 UI 基线，收敛为七页，明确统一数据源、联动/指标、演示场景、前端模型与契约、开发步骤和验收；真实后端/接入/认证移至后续，v1.2 单独归档。

## 14. 实施进度：基础框架与发票审核增量（2026-12-01）

本轮已实现 React/TypeScript/Vite 工程、统一 UI 入口、双语外壳与七页路由、MockTransport/领域规则/版本化本地持久化。已开放概览、发票列表、审核详情和采购分析；其余三页明确标记为后续迭代，不宣称已完成。

发票链路：上传固定虚构样本 → 模拟处理 → 待审核 → 修改字段/分类 → 保存/确认审核 → 概览采购与待办、采购类别/供应商分析同步更新 → 明细追溯。包含金额校验、失败保留输入、重复提交防护、已审核只读、操作历史、刷新恢复、中断重试和重置。

当前样本为 18 张发票、3 个供应商、4 类别、60 天模拟日指标；完整 Demo 的更多模型与样本在后续阶段补齐。真实文件上传/PDF/OCR 不在本轮交付。

组件条件更新：用户明确没有正式 CC FE Kit 安装或仓库信息，因此本轮采用文档公开源码本地快照。组件 API 和 Booming UI 基线保持；缺失主题、空状态资源与可访问性补丁单独记录。此模式不是正式包接入，不应宣称与未公开完整主题完全一致；未来正式包仍经统一入口替换。详细来源见 `docs/COMPONENTS.md`。

运行和演示见 `README.md`，验证与限制见 `docs/VALIDATION.md`。17 项业务测试通过；浏览器验证 $500 审核使当日采购从 $1,100 变为 $1,600，待审核由 1 变 0。

- v1.4（2026-12-01）：记录首个开发增量、文档源码接入方式与验收边界；后续完整 Demo 范围不变。

## 补充：Booming 视觉执行约束（2026-12-01）
发票列表采用 Booming 列表模板，而非在列表上方叠加标题和演示说明。公共侧栏236px，顶部门店区、折叠入口、48px导航项和二级返回结构对齐；演示控制收纳到侧栏底部图标入口。内容外边距8px、白底圆角16px、内部24px，搜索/筛选/表头起点分别为32/96/160px。筛选采用48px灰色胶囊，表头14px/500，分页32px。后续页面须按同类型页面校验布局、密度与组件状态，不能仅以主色相同作为验收。业务闭环和Mock数据模型保持原方案。

## 资金流水模块实施结果（v1.5）

D04 已完成：流水列表搜索、日期/类别/状态/方向筛选、分页、详情抽屉、分类/金额拆分弹窗、付款关联管理、发票双向跳转和本地操作历史。D02 新增同日期现金流来源、支出分类与待分类下钻。

数据模型新增 Transaction（固定方向/状态/金额/供应商、version）、Allocation（categoryId/amount）、PaymentAllocation（invoiceId/amount）和 TransactionEvent（前后快照）。本地 Mock 中两类 allocation 嵌入 Transaction，由 saveTransaction 原子替换；getLedger 返回流水、发票和历史。金额仍以字符串传递、整数美分计算。dataRevision 驱动跨页更新。

约束：拆分正数且合计等于流水金额；付款总额不得超过流水金额，跨流水关联总额不得超过发票金额；仅同供应商、已审核普通发票及已入账外部支出可关联。支持部分付款、多发票付款和解绑，信用单不作为普通付款目标。采购口径不随付款关联改变。

兼容迁移：缺少流水字段的旧版 Store 自动补充60天流水并保留原发票、历史和指标基线；新增123笔合成流水，包括待入账和内部转账示例。保留单标签页限制，不接真实银行。当前增量不包含银行导入、流水状态修改、退款核销及跨供应商付款。

后续按原顺序推进模拟POS同步、每日摘要；本次不宣称这两个模块已完成。

## MenuSifu POS Mock 同步实施结果（v1.6，2026-12-01）

当前源码目录为 `D:\develop\repo_ai\scm_demo`。D06 已实现；每日摘要仍待后续增量。组件继续通过 src/ui 使用现有 Kit 源码快照，连接页采用 Booming 白色分组卡及记录表，不接真实 Open-API。

- Connection：未连接→连接中→已模拟连接；不采集凭证。连接页及演示控制支持注入下一次同步失败/部分成功，消费后恢复成功。
- PosRecord：外部ID、版本、营业日、订单/退款、完成/取消、原价/折扣/税/小费。按ID和版本upsert，退款归属发生日，取消单贡献零，税和小费排除。
- SyncRun：运行ID、命令ID、批次、父重试记录、尝试次数、运行/成功/失败/部分成功/中断、开始/结束时间、每分片结果及新增/更新/跳过计数。
- 固定批次：POS-1201（订单和退款两分片）、POS-1130（补录两分片）、POS-1201-V2（单分片修订，依赖首批完成）。只有一个待重试分片时不能伪装“部分成功”，对应注入会产生失败。
- 部分成功按分片提交；检查点与数据共同保存。重试创建新历史记录，只补全缺失分片；重放完整批次按外部ID+版本跳过；旧版本不能覆盖新版本。同一Mock实例阻止并发同步，命令ID防止重复提交。
- 刷新后连接中状态回到未连接；运行中同步记为中断，已提交分片不丢失。重置取消在途任务。保持单标签页演示边界。
- 经营概览的销售、趋势、销售来源与完整性使用相同数据。净销售由原始合成日汇总加同步增量计算；来源抽屉明确区分原始汇总与新订单，避免把日汇总冒充逐笔订单。采购、人工、现金指标不重复变化。
- 兼容迁移：旧Store缺少pos字段时增加空连接状态，不覆盖原发票、流水、付款关联和日汇总。

验证：40项领域/API测试、类型检查、lint和生产构建通过。当前对话的浏览器工具因旧scm_test目录已不存在而无法启动，本轮页面点击与截图验收尚未完成，应在对话工作目录切换到scm_demo后补验；不能将自动化领域测试等同于浏览器验收。

## 每日摘要模块实施结果（v1.7，2026-12-01）

D07 已实现本地规则摘要；不接真实AI、消息发送或定时任务。此前各增量章节中的“摘要后续开发”为当时状态，以本节为准。

### 页面与联动

- `/digests?date=YYYY-MM-DD&version=N`：单营业日选择、生成/重新生成、四类指标、规则发现与待办、采购销售比/人工成本率、覆盖与待入账口径、历史版本表。
- `source=sales/purchase/labor/cash/pending/sync`：来源抽屉，显示所选版本的来源ID、金额、版本及当前值；下钻进入当前记录。当前数据变化时清晰提示，旧摘要数字仍保留。来源页面可返回原摘要版本。
- 经营概览：单日显示最新摘要状态与入口；多日只提供注明日期的结束日摘要入口，不直接对比多日指标。
- 控件采用现有Kit Button/DatePicker/Tag/Alert，以及统一UI层的Table/Drawer/Form；沿用Booming白底分组卡、圆角、字号和间距。

### 模型、生成与更新提示

Digest保存ID、营业日、日内version、operationId、生成时间、dataRevision、ruleVersion=1、四类指标及比率、规则发现和完整来源快照。来源包含当日发票、流水（含分类和付款关联）、原始日汇总、POS订单/退款、未完成批次ID，均保留原ID和版本。

统一API提供listDigests(date)、getDigest(id)、generateDigest(date, operationId)。生成时原子读取当前Store并追加不可变快照，操作ID幂等；并发不同命令获得连续日内版本。重复生成也新增历史，不覆盖旧版。失败不追加版本；重置阻止在途生成写回。

摘要自身生成会递增全局dataRevision，因此更新提示不简单比较全局revision：按相同日期的排序后来源快照比较，排除摘要历史本身、语言、连接控制和其他日期数据。分类/付款关联、发票版本、POS修订或缺失分片变化会触发更新提示。dataRevision仍保存在摘要中用于追溯。

固定规则：采购销售比>35%、人工成本率>30%、负现金净流量、待审核发票、待分类入账流水、人工缺失、日期或POS覆盖不完整。金额口径复用经营概览函数；缺失与非正销售分母不生成误导性比率。规则不等同于AI分析或经营诊断。

### 持久化与验证

旧Store缺少digests字段时追加空数组，不覆盖已有发票、流水、付款关系或POS记录。刷新恢复历史版本；演示重置清除摘要。保持单标签页、本地Mock边界。

53项领域/API测试通过（新增13项摘要测试），类型检查、lint与生产构建通过。浏览器工具仍因旧scm_test工作目录无效而无法启动，当前增量未完成浏览器点击与视觉验收，应在工作目录更新到scm_demo后补验。
