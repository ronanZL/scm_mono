# PrimeBites MVP 产品需求与技术实施方案

- 版本：v1.2
- 更新日期：2026-11-30
- 状态：实施基线草案；已纳入用户明确的 TypeScript 服务端、组件规范和 UI 参考要求
- 交付范围：产品需求、页面结构、数据模型、技术架构、设计规范、开发阶段与验收
- 本文是复刻产品的实施建议，不是 PrimeBites 内部架构说明。

## 1. 已确定的决策

1. 服务端采用 TypeScript + NestJS，采用模块化单体与独立异步 Worker。
2. 第一版为响应式 Web，支持手机拍照上传；原生 App 不在首版范围。
3. 基础交互组件必须优先使用用户指定的 CC FE Kit 文档对应实现，不能以另一套组件库替代。
4. UI 布局、导航结构与视觉组合改为参考 Booming Loyalty QA 平台；此前 GitHub MenuSifu 演示平台不再作为实施或验收依据。
5. 数据库 PostgreSQL，ORM 与迁移使用 Prisma；金额使用 Decimal，API 以字符串传递。
6. 第一版通过 MenuSifu Open-API 抓取 MenuSifu POS 已上云的门店、订单等数据，打通采购发票、银行 CSV、经营报表和每日摘要；只读 AI 不阻塞核心版。
7. 银行自动连接、邮件收票、原生 App、完整库存和配方成本进入后续阶段。
8. 第一阶段仅本地运行、独立测试账号、不接入现有 SSO、不部署 AWS；通过认证、文件和任务适配接口保留替换能力。
9. 已确定美国单店、中英双语，暂不扩展集团和区域管理。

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
- Expo 多端参考：https://docs.expo.dev/workflow/web/
- 发票识别候选：https://docs.aws.amazon.com/textract/latest/APIReference/API_AnalyzeExpense.html

2026-11-30 已通过本地 Chrome 核查 CC FE Kit、Figma Foundation 和新的 Booming Loyalty 平台。旧 UI 参考已废止；新版浏览范围和实测参数见第 7 节。未提交表单、启用服务或修改业务配置，最后恢复经营概览。

## 2. 产品目标与假设

目标：让单店餐厅老板每天用几分钟查看销售、人工、采购与资金变化，知道哪些数据缺失、哪些单据需处理，并能追溯关键数字。

已确定美国独立餐厅市场、中英双语、单租户单门店。底层保留 location_id，但首版不做集团、区域和多店汇总。首个 POS 为 MenuSifu POS，经 MenuSifu Open-API 获取已上云的数据，不直接连接门店 POS。接口地址、鉴权、分页、增量字段、订单生命周期与人工数据覆盖仍需接口文档验证。

核心流程：
- 接入 POS → 获取销售与人工 → 统一营业日及口径。
- 上传发票 → 识别 → 校验 → 人工审核 → 采购分析。
- 导入流水 → 去重 → 分类/拆分 → 现金变动分析。
- 汇总已验证数据 → 经营首页 → 每日摘要 → 明细追溯。

### 2.1 用户与权限

| 角色 | 权限 |
| --- | --- |
| Owner 老板 | 门店全部业务、银行流水、连接、成员与规则管理 |
| Manager 店长 | 销售、人工、采购、发票审核；默认不可查看银行数据 |
| Support 内部运营 | 仅处理被授权租户的识别问题，限时授权并审计 |

Support 与客户角色分离。前端 WithHidden 或菜单隐藏仅控制显示，不能代替服务端鉴权。

## 3. 功能范围和优先级

| 编号 | 模块 | 首版范围 | 验收重点 |
| --- | --- | --- | --- |
| F01 | 初始化 | 门店名称、币种、时区、营业日边界、周起始日、语言 | 口径配置可追溯，修改影响明确 |
| F02 | POS | MenuSifu Open-API 门店/订单抓取、销售汇总、回填/增量/重试；人工仅在接口提供相应数据时接入 | 重复执行不重复统计；未提供人工数据时显示缺失 |
| F03 | 发票采集 | 图片/PDF、手机拍照、原件保存、处理状态 | 上传与识别失败可恢复 |
| F04 | 发票识别审核 | 供应商、单号、日期、类型、总额、税费、行项目、类别 | 人工审核后才计入正式采购额 |
| F05 | 流水导入 | CSV 模板、列映射、预览、错误提示、去重、分类拆分 | 导入批次可追溯 |
| F06 | 分类规则 | 描述关键词匹配、优先级、启用状态、影响预览 | 历史应用需确认且有审计 |
| F07 | 经营首页 | 销售、采购、人工、现金净流量、趋势、完整性、待办 | 缺数据不能显示为零 |
| F08 | 分析 | 日/周/月、供应商/类别、销售人工对比、下钻 | 报表和明细数值一致 |
| F09 | 每日摘要 | 站内归档、简单阈值异常、待审核和同步问题 | 保存生成快照与证据引用 |
| F10 | 管理 | 成员、供应商、连接状态、审计记录 | 权限边界正确 |
| F11 | AI 试点 | 只读问答、统计范围、来源链接、数据不足说明 | 不直接执行 SQL 或修改数据 |

F01–F10 为核心版；F11 不阻塞核心版上线。

暂不实现：Plaid 自动同步、邮件发票入口、供应商 EDI、支付、库存盘点、配方成本、理论耗用、多店调拨、预测、AI 写操作、付费订阅和完整会计账簿。

## 4. 指标口径与业务规则

| 指标 | 定义 |
| --- | --- |
| 净销售额 | POS 标准化后的销售；明确折扣、退款、税、小费处理，保留原始字段 |
| 采购额 | 单据日期内已审核发票减信用单，税费按统一策略单列或归入 |
| 人工成本 | POS 提供的工资成本；仅有工时且缺工资数据时显示缺失 |
| 人工成本率 | 同期人工成本 / 净销售额；分母为零显示不可计算 |
| 采购销售比 | 同期采购额 / 净销售额；不称为食材耗用率 |
| 现金净流量 | 导入期间已确认流水流入减流出，内部转账单列 |
| 余额 | 仅在期初余额和完整流水覆盖均确认时计算，否则不宣称银行当前余额 |

必须遵守：
1. 发票与银行付款不能相加为两份成本；采购发生和支付分别展示。
2. POS 营收与银行到账不强制相等，税费、小费、手续费、结算延迟分别解释。
3. 未审核、识别失败、未同步、部分同步和真实零值必须区分。
4. 金额用 PostgreSQL NUMERIC 和 Prisma Decimal；禁止 JS Number 累计财务金额。
5. 保存 UTC 与来源时间，按门店时区和营业日边界生成 business_date。
6. 人工修改必须留痕；已发布摘要保留旧快照，重算生成新版本。
7. 规则默认只处理新流水；回溯历史先预览范围。
8. 待入账与已入账分离；未来接入 Plaid 时支持 pending 删除、posted 新增的转换。
9. 金额校验容差、币种小数位、退款日期归属在第一周指标字典中冻结。

## 5. 页面结构与交互设计

### 5.1 信息架构

沿用 Booming Loyalty 的左侧门店信息、可收起主导航和侧栏内可返回二级目录。右侧为页面级工具栏和内容区，不设置旧参考平台的固定全局顶部工具栏。MVP 业务模块：

- 经营概览：今日/昨日概览、待处理事项、每日摘要。
- 发票与采购：发票列表、供应商、采购分析。
- 资金流水：流水列表、导入记录、分类规则。
- 销售与人工：销售趋势、人工分析。
- 连接与设置：数据连接、同步记录、门店设置、成员权限。
- AI 助手：经营概览页操作区或独立导航入口，试点开放；不为其新增全局顶部栏。

左上显示当前门店与折叠入口，侧栏底部放语言与测试账号入口。右侧标题、说明、筛选、主操作跟随页面，不展示集团/区域/全部门店筛选。CRM 会员、券包、营销功能仅用于学习界面组织方式，不加入 MVP。

### 5.2 页面清单

| 页面 / 建议路由 | 内容 | 组件与布局 |
| --- | --- | --- |
| /onboarding | 门店及数据源引导 | Input、Select、Button、Alert |
| /dashboard | 数据状态、4 类指标、趋势、待办、摘要 | Flex、业务指标卡、DatePicker、Tag |
| /invoices | 发票状态、日期、供应商、金额、搜索、上传 | SearchInput、SelectFilter、DatePicker、Button、列表适配 |
| /invoices/:id | 原件、字段、行项目、校验、审核历史 | Splitter、Image/PDF 预览、Input、InputNumber、Select、Alert |
| /transactions | 账户/日期/类别、流水、拆分、付款关联 | SelectFilter、DatePicker、Tag、Modal |
| /transactions/import | 上传→映射→校验→确认→结果 | 受控步骤页、Alert、Button、列表适配 |
| /rules | 规则列表、优先级、启用、历史应用预览 | Switch、Input、Select、Modal、Confirm |
| /costs | 类别、供应商、趋势及来源明细 | 图表适配、SelectFilter、DatePicker |
| /sales-labor | 净销售、工时、人工成本与成本率 | 指标卡、图表适配、Tooltip、Alert |
| /digests | 每日摘要和 Findings | Text、Tag、Alert、来源链接 |
| /connections | POS 连接、进度、历史回填、重试 | Button、Tag、Alert |
| /settings/* | 门店、成员、供应商、偏好 | 表单适配、Input、Select、Modal |
| AI 面板 | 问题、回答、来源、范围和反馈 | Modal/独立页，按屏幕尺寸切换 |

发票详情使用独立页面，桌面采用 Splitter 左侧原件、右侧字段；不能把复杂审核强行放在小弹窗。手机切换为纵向区域或原件/字段切换，保持同一业务状态。

所有数据页至少覆盖：加载、首次空状态、筛选无结果、错误、部分数据、无权限、成功。保存失败保留输入；请求期间阻止重复提交；金额右对齐、统一币种与小数位；筛选变化重置分页。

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
- 同一操作区域尽量只有一个 primary；异步操作绑定 loading/disabled，后端同时保证幂等。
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
| 数量金额输入 | InputNumber；提交前保持精确金额字符串并在服务端校验 |
| 状态和风险说明 | Tag、Alert、Tooltip |
| 空状态 | Empty |
| 操作反馈 | Message |
| 确认操作 | Confirm；具体 API 在实现时读取对应文档 |
| 发票原件 | Image；PDF 需要独立预览适配 |
| 双栏审核 | Splitter，已确认可调尺寸、垂直、折叠、延迟渲染能力 |
| 通用布局 | Flex |
| 文本 | Text |
| 前端条件显示 | WithHidden，仅用于展示 |

本次文档目录未见 Table、Form、Pagination、Upload、Chart 的独立条目。不能把它们描述为已验证的 Kit 组件。接入时检查正式包导出；确实缺失时，优先使用与 Kit 兼容版本的 antd 能力，经 packages/ui 统一适配。图表单独选型并匹配同一主题。禁止每个页面自行引入另一套 UI 系统。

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

### 7.4 页面模板及 MVP 映射

| 模板 | 参考 | MVP 应用 |
| --- | --- | --- |
| 初始化引导 | 经营概览、等级/积分启用页 | 首次连接 Open-API、首张发票、首次流水导入 |
| 数据概览 | 顾客分析 | 销售、采购、人工、现金指标及数据完整性 |
| 标准列表 | 会员列表、营销活动 | 发票、流水、供应商、分类规则、同步记录 |
| 设置表单 | 会员设置、礼品卡售卖规则 | 门店口径、连接配置、规则编辑 |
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
4. 门店/连接设置：页签/保存操作+白色分组表单。

验收视口 1440×900、1280×800、390×844。检查侧栏、按钮/筛选尺寸、表格、圆角、主题、错误/空状态、中英布局与可访问性。参考平台没有核实的交互，以 CC FE Kit 和 MVP 可用性要求补齐。

## 8. 核心数据模型

门店业务记录包含 tenant_id、location_id、created_at、updated_at。tenant/user 等根实体按关系关联，不机械添加 location_id。租户和门店边界由服务端从登录身份与成员关系解析。

| 实体 | 核心字段 | 作用 |
| --- | --- | --- |
| tenant / location | 名称、币种、时区、营业日边界、周起始日 | 组织和口径 |
| user / membership | 身份 subject、tenant、role、status | 身份权限 |
| integration_connection | provider、external_location_id、credential_ref、cursor、status | 外部连接 |
| sync_run | connection、范围、status、计数、error、attempt | 同步监控 |
| source_record | connection、record_type、external_id、version/hash、payload_ref | 原始证据与幂等 |
| sales_daily | business_date、销售、折扣、退款、税、小费、净销售、完整性 | 销售标准模型 |
| labor_daily | business_date、工时、工资成本、完整性 | 人工指标 |
| vendor | 名称、别名、外部映射 | 供应商标准化 |
| document | object_key、hash、mime、上传者、status | 原件 |
| invoice | vendor、number、date、type、subtotal、tax、discount、total、status、version | 发票主表 |
| invoice_line | invoice、描述、数量、单位、单价、金额、category、confidence | 明细 |
| financial_account | 名称、类型、来源、期初余额及日期、完整性 | 资金账户 |
| import_batch / import_row | 文件、映射版本、状态、行号、错误、fingerprint | CSV 导入和纠错 |
| bank_transaction | account、external_id/fingerprint、date、amount、description、status、transfer_group | 流水 |
| transaction_allocation | transaction、category、amount | 分类拆分 |
| payment_allocation | transaction、invoice、amount | 多对多付款关联 |
| category / categorization_rule | 层级、条件、优先级、enabled、版本 | 分类规则 |
| daily_digest / finding | 日期、版本、快照、证据、状态 | 摘要和发现 |
| audit_event | actor、tenant、对象、action、前后值、request_id | 审计 |
| outbox_event | event_type、aggregate_id、payload、status | 数据提交与异步投递一致性 |
| chat_session / chat_message | 用户、门店、范围、消息、来源、模型版本 | AI 试点，后置 |

约束：
- 外部唯一键为 connection_id + record_type + external_id；变更更新版本。
- CSV 来源缺少稳定 ID 时使用批次及行指纹，疑似重复提示人工，不误删同日同额的真实交易。
- 文件哈希判定完全重复；供应商/单号/日期/金额判定疑似重复。
- 发票审核使用 version 乐观锁，避免覆盖其他人的修改。
- 分类拆分金额合计等于流水金额；付款关联金额不能超出可分配金额。
- 付款关联只建立证据关系，不再生成采购额。
- 金额建议 NUMERIC(20,4)，数量/单价按实际精度单独定义，展示按币种舍入。
- 第一阶段原始载荷与大文件放本地受控目录，经 StoragePort 读写；后续可替换 S3，数据库保存索引和必要 JSONB；密钥不放原始载荷或审计日志。

### 8.1 状态与一致性

发票：UPLOADED → PROCESSING → NEEDS_REVIEW → APPROVED；处理异常为 FAILED，可重试回 PROCESSING。作废采用 VOIDED 并留痕。
任务：QUEUED → RUNNING → SUCCEEDED / PARTIAL / FAILED。
导入：UPLOADED → VALIDATED → CONFIRMED → IMPORTING → COMPLETED / PARTIAL / FAILED。

本地使用 PostgreSQL 持久化任务表和 Worker，按至少一次处理语义设计；后续通过 QueuePort 替换 SQS。以 job_key + 数据库唯一约束保障幂等，配置重试、死信队列和重放。审核与 outbox 在一个事务内提交，异步重算受影响日期，避免“审核成功但报表永远未更新”。

## 9. 技术实施方案

### 9.1 技术栈

| 层次 | 选型 |
| --- | --- |
| 前端 | React + TypeScript，Vite；以 Kit peer dependencies 决定兼容版本 |
| UI | 指定 CC FE Kit，统一 packages/ui 适配；主题 token 与 Less 按库要求接入 |
| 路由与服务状态 | React Router；服务端查询状态使用统一 Query 层，版本接入时锁定 |
| 服务端 | TypeScript + NestJS |
| 数据库/ORM | PostgreSQL + Prisma |
| 请求校验 | DTO + class-validator；服务端独立校验 |
| API | REST JSON + OpenAPI/Swagger，生成前端客户端 |
| 文件 | 本地受控目录 + StoragePort，鉴权 API 上传下载；后续替换 S3 |
| 异步 | PostgreSQL 持久化任务表 + 独立 NestJS Worker，QueuePort 预留 SQS 适配 |
| 认证 | 本地独立测试账号 + 服务端会话，AuthPort 预留后续 OIDC/SSO 替换 |
| 日志 | Pino，request_id / job_id / tenant_id 关联，敏感字段脱敏 |
| 测试 | Jest + Supertest；前端关键流程 Playwright |
| 仓库 | pnpm workspace；API、Worker、Web 与共享包 |
| 运行 | 第一阶段本地 Web/API/Worker/PostgreSQL；Docker Compose 可选，不部署 AWS |

第一版使用 React Web 以匹配指定组件库，不采用 Expo Web 作为实现基线；未来移动 App 可共享 API 类型和业务规则，但不假定直接复用 DOM 组件。

### 9.2 仓库建议

~~~text
apps/
  web/                 # 页面、路由、功能模块
  api/                 # NestJS HTTP 应用
  worker/              # 同步、识别、重算、摘要
packages/
  ui/                  # Kit 统一入口、主题、缺失组件适配
  api-client/          # OpenAPI 生成客户端
  domain/              # 纯领域类型与规则；不依赖数据库 SDK
  database/            # Prisma schema、migration、仓储支持
  config/              # TS / lint / test 配置
docs/
  design/              # token 映射、样板页和验收记录
  api/                 # 指标和接口约定
~~~

模块边界：Identity、Tenant、Integrations、Invoices、Transactions、Categories、Metrics、Digests、Audit、Assistant。控制器只处理协议，业务服务处理用例，连接器隔离外部接口。

前端不得直接导入 Prisma、NestJS 或服务端密钥配置，避免把服务端 SDK 打进浏览器。

### 9.3 API 与错误协议

- /v1/locations：门店与口径。
- /v1/connections、/v1/sync-runs：接入、同步、重试。
- /v1/documents、/v1/invoices：上传初始化、识别状态、审核、明细。
- /v1/import-batches、/v1/transactions：导入预览/确认、流水、拆分。
- /v1/categorization-rules：规则 CRUD、预览、应用。
- /v1/metrics/*、/v1/digests：指标、摘要、证据来源。
- /v1/assistant/*：只读问答与 SSE，试点开放。

关键写请求支持 Idempotency-Key；审核提交携带 version。列表统一分页、筛选和排序白名单。错误返回 code、message、fieldErrors、requestId；不返回堆栈。金额字符串、时间 ISO 8601、营业日 YYYY-MM-DD，区分 amount 与 formattedAmount。

### 9.4 发票识别与 AI

识别服务采用适配器。第一阶段不依赖 AWS Textract，提供本地/可配置非 AWS 识别适配以及人工录入兜底；模拟识别只用于开发，必须标记，不能作为真实识别验收通过。具体识别能力和样本质量需选型验证，Textract 仅留作后续候选。输出必须经过字段格式、金额勾稽、重复检测和人工审核。记录模型/解析版本、置信度与修正结果。

AI 仅调用 get_sales_summary、get_purchase_breakdown、get_cash_movements 等受控工具；tenant/location 由服务端注入。数字由指标服务计算，模型负责解释。回答附时间范围、数据完整性和来源链接；超出能力时明确拒绝推断。不给模型任意 SQL 或写操作权限。

### 9.5 安全与运维

租户隔离同时覆盖查询、对象下载、后台任务与 AI 工具。本地凭据使用不提交版本库的环境配置/受限文件，数据库仅保留引用；后续接入密钥管理服务。测试账号也使用密码哈希与服务端角色校验，不使用跳过鉴权的假登录。文件检查类型、大小和内容风险，采用不可猜测对象键。审计记录访问和修改；备份、恢复、任务重放及告警均需验证。

第一阶段只在本机运行并绑定回环地址，采用独立测试账号、授权测试数据/脱敏样本。调用 MenuSifu Open-API 不等于应用部署上云；仅本地运行也不意味着自动禁止网络 API。任何外部 OCR/AI 传输需符合样本使用约定。同步失败、死信积压、识别失败率和数据缺失必须可观测。


### 9.6 MenuSifu Open-API 与本地运行

- 数据链路：MenuSifu POS 已上云数据 → MenuSifu Open-API → 本地 Connector/Worker → 原始记录 → 标准化订单及日汇总。
- 已确认抓取方向为门店和订单等；不能假定已有工资、工时或完整退款数据接口。
- 接入前核实 base URL、测试环境、鉴权/签名、门店授权、分页、频控、更新时间字段、历史范围、退款/取消/改单语义。
- 支持首次回填、游标/时间窗口增量、重叠窗口去重、失败重试与同步记录；保留来源订单 ID。
- 后端调用 Open-API；浏览器不保存 API 密钥，也不直接访问上游接口。
- AuthPort、StoragePort、QueuePort、OcrPort 统一隔离厂商和环境依赖。
- 本地数据库/文件持久化；重启后任务和审核状态可恢复；备份恢复验证在本地执行。
- 第一阶段不要求 AWS 账号、S3、SQS、托管 OIDC 或现有 SSO 配置才能启动。

## 10. 分阶段开发计划

估算前提：2 后端、1 前端、1 测试，产品/设计兼职，10–12 周；组件包访问和 MenuSifu Open-API 测试权限及时到位。外部审批等待不计入开发工期。

| 阶段 | 时间 | 交付 | 退出标准 |
| --- | --- | --- | --- |
| 0 定义与接入验证 | 第 1 周 | 指标字典、Open-API 契约/样本、本地测试登录、Kit 接入、主题映射、四张样板设计 | 样本可手算核对；组件无依赖冲突；包导出已验证 |
| 1 基础框架 | 第 2–3 周 | 新 UI 外壳、独立测试登录、本地数据库/文件/任务、Open-API 骨架 | 两租户隔离；样板页通过；任务幂等 |
| 2 发票闭环 | 第 4–5 周 | 识别、Splitter 审核、供应商/类别、重复检测、采购汇总 | 真样本可完成上传到审核到下钻 |
| 3 经营核心版 | 第 6–7 周 | POS 销售人工、CSV/规则、首页、报表、付款关联 | 数值与基准一致；错误/空/部分状态完整 |
| 4 摘要与试点 | 第 8–9 周 | 摘要、基础异常、只读 AI 可选、本地授权门店样本验证 | 连续使用，问题闭环，数字可追溯 |
| 5 稳定发布 | 第 10–12 周 | 兼容/性能/权限测试、本地恢复验证、启动说明与可交付包 | 本地验收通过，连续运行验证；外部门店试点和云部署另行安排 |

阶段 3 即可交付核心版。AI 不阻塞发布。后续按反馈排序：Plaid → 邮件收票 → 原生 App → 经确认的 AI 分类写操作 → 多门店等。

## 11. 验收标准与成功指标

### 11.1 数据和业务

- 同一 POS 同步或 CSV 重放不增加重复数据。
- 已审核样本汇总与基准一致，差异只能来自已定义舍入。
- 所有关键指标可下钻；采购、付款、收入和余额口径不混用。
- 缺失、失败、待审核不被当作零。
- 分类和发票修正可追溯，影响期间可重算。
- AI 范围、来源正确，资料不足时不编造。

### 11.2 UI 和组件

- 已有 Kit 组件不得绕过统一入口另行实现。
- Button soft 与危险态按库实现；Modal 使用 onClose/onConfirm 定制 API。
- 通过三种验收视口的样板页和完整业务流。
- 搜索/筛选/分页/返回状态合理；列表金额对齐，长文案与中英切换不破版。
- 所有主流程可键盘操作；表单错误关联字段；Modal 焦点恢复。
- 仅隐藏控件不能通过服务端越权请求。
- 不再引用旧 GitHub 平台；以 Booming Loyalty 新版页面组合验收，不复制 CRM 业务范围、无效多店筛选和混用语言文案。

### 11.3 工程与发布

- TypeScript 类型检查、lint、单元/接口/关键 E2E 通过。
- 关键测试覆盖权限、精确金额、营业日、幂等、导入回放、审核冲突及任务重试。
- 使用包含成功、错误、空、部分数据的测试样本，不只测试正常路径。
- 本地备份恢复成功；任务失败告警和重放可用；后续云发布再补部署回滚验证。
- 具体性能门槛在第 0 阶段根据试点数据量冻结，记录测试环境和样本规模。

跟踪首次获得有效报表时间、每张发票审核耗时、同步成功率、老板每周处理事项次数及 14 天使用留存。OCR 准确率按字段和金额分别统计，不能只给一个综合分数。

## 12. 启动前核实项与风险

| 项目 | 当前状态 | 处理 |
| --- | --- | --- |
| TypeScript 服务端 | 已明确 | NestJS 方案执行 |
| 指定组件/UI 参考 | 已查看并纳入 | 按本文 6–7 节验收 |
| Kit 包名/registry/版本/依赖 | 文档未说明 | 第 0 阶段获取正式包或仓库并验证，不自行猜测 |
| Table/Form/Upload 等能力 | 本次目录未见 | 查正式导出，缺失时统一适配兼容 antd |
| 首个 POS | 已确定 MenuSifu POS / Open-API | 待提供接口文档、测试授权及样本；人工覆盖待核实 |
| 目标客户 | 已确定美国单店、中英双语 | 样本规模待确认，不扩展集团/区域 |
| 运行与认证 | 已确定本地、独立测试账号、无 SSO/无 AWS | 保留适配接口；OCR 实现仍需样本评测 |
| UI 基线 | 已改为 Booming Loyalty QA | 已核实主要子页；启用后配置/有数据详情/移动端尚未核实，验收四张样板 |
| 多来源数据口径 | 主要业务风险 | 先冻结指标字典和手算基准，后开发报表 |

## 13. 版本变更记录

- v1.0：确定 MVP 功能、页面、数据模型与分阶段计划。
- v1.1：服务端固定 TypeScript + NestJS；组件实现改为指定 CC FE Kit；纳入 MenuSifu 参考平台的导航、卡片和样式证据；增加组件 API、缺失能力处理、样板页、响应式与视觉验收；补充导入批次、乐观锁、outbox 和实施前置条件。

- v1.2：废止旧 GitHub UI 参考，改用 Booming Loyalty QA；记录全模块主要页面观测、新外壳与样式参数；同步 MenuSifu Open-API、美国单店双语及第一阶段本地运行/独立账号/无 AWS 无 SSO 决策。
