# 原基线输入输出约定 v3.0

本契约只约束原forecast_tool.py。完整事件数值化报告另见[report-data-contract.md](report-data-contract.md)，采用独立report-1.0及reference_scenario；不能把低证据先验伪装成本契约的正式调整。

这是给准备数据和运行工具时使用的技术说明。对店长交付时，使用业务名称和大白话，字段名留在附件。示例完整输入见 [examples/input.json](../examples/input.json)，全部为模拟数据。

目录：单次范围｜请求与历史｜日历营业｜事件检查与记录｜调整｜回测｜选样｜输出｜多项汇总。

## 单次计算范围

一个输入只计算一个“门店或已核验品牌汇总 × 渠道 × 指标 × 平台范围 × 时间口径 × 时段 × 经营阶段”序列。多个门店/平台/时段逐项运行，不能把混合历史放进一次调用。历史、调整和回测逐条明示以下七个维度：

```text
scope_id + channel + metric + platform + time_basis + slot_id + regime_id
```

一个序列内 `business_date` 唯一；平台汇总使用一个明确的 `platform` 标识，`platform_members` 列出实际平台。事件发生在其中任何平台都可能影响汇总，不能漏掉子平台事件。brand 的 store_ids 必须列全；逐店预测后求和在外层完成，工具不会仅凭 aggregation_method 标签自动分店。

### 顶层

| 字段 | 内容 |
|---|---|
| schema_version | 固定字符串 `3.0` |
| authorized | 是否获准使用本次数据，布尔值；false 时输出暂不预测 |
| request / scope | 请求口径与经营范围 |
| history | 同一序列的历史计数及核验记录 |
| target_status | 按目标日期记录该时段的营业/接单状态 |
| calendar_overrides | 特殊日历及证据，普通日期可省略 |
| event_source_checks | 五类来源检查；未提供的类型按未接入、未检查补齐 |
| operating_events | 已识别事件，可为空 |
| target_adjustments | 已推导的数字调整，可为空；不是所有事件都有调整 |
| backtest_residuals | 含完整时间和口径的滚动回测记录，可为空 |

## 请求与范围

request 必填：`conversation_date`、`timezone`、`reference_end_date`、`data_complete_through`、`data_as_of`、`channel`、`metric`、`platform`、`regime_id`、`time_basis`、`counting_rule`、`reference_data_source`、`slot`。

- 日期严格为 YYYY-MM-DD；时间为含偏移的 ISO 格式，例如 `2026-09-14T08:00:00+08:00`。timezone 为 IANA 名称，例如 Asia/Shanghai。
- 默认预测从对话当地日期的次日开始，连续7天；可显式设 `forecast_start_date`、`forecast_end_date`、范围内的 `primary_target_date`。当前工具只算数据截止之后尚未开始的完整时段，不能用未结束时段充当完整实际量。
- `reference_end_date` 不晚于完整数据截止，且早于预测开始；该参考时段在 data_as_of 前已结束。
- 主窗口 `primary_reference_days=14`；`candidate_lookback_days` 默认56，可在14–56内声明。不得通过缩短主窗口掩盖缺失。
- `platform_members` 默认仅 platform 自身；汇总平台须列出真实成员，不接受通配符成员。
- `counting_rule` 说明儿童/员工餐、补单/退款、去重、时间归属等实际规则。`regime_id` 标识可比经营阶段，迁址、关键口径变更不能仅改标签继续用旧历史。
- `include_same_weekday_comparison` 默认false，用户要求时设true。

slot 必含 `slot_id`、中文 `label`、`start_minute`、`end_minute`。从 business_date 当地00:00起算分钟，使用左含右不含区间。全天为0–1440，11:30–12:00为690–720；20:00至次日02:00为1200–1560并归到开始日期。长度不超过24小时；不能把跨夜时段又计入次日重叠结果。

scope 必含 `scope_type`（store/brand）、`scope_id`、`scope_name`、唯一非空 `store_ids`、`aggregation_method`、`lifecycle`。

- store：store_ids只能是本店，aggregation_method=single_store。
- brand：仅处理已核验的汇总历史，aggregation_method=aggregate_history，可信度最高低；无法定位单店异常必须说明。
- lifecycle=established/new/reopened/unknown；后三种尚未建立可比历史时暂不预测，不靠模拟数据补齐。

## 历史记录

每条历史必含七维口径、business_date，以及：

| 字段 | 说明 |
|---|---|
| actual_value | 与 metric 相同单位的非负整数；缺失可null但该记录不参与基线 |
| data_complete / count_reliable | 明确布尔值；不完整或不可靠不参与基线 |
| business_status | open/closed/partial/unknown，只有open可用于普通基线 |
| capacity_constrained | true/false/null；已知受限样本排除；未知或缺字段可作已完成量暂定参考，不假定能力无限 |
| event_free | true/false/null；有已确认重叠事件时强制false；仅有未确认计划时为null并排除；true缺检查覆盖时降为null |
| observed_at | 观察/形成该记录的时间；不晚于统一截止，完整记录不能早于该时段结束 |
| data_source / source_record_id | 来源与原记录标识，不存手机号、密码或无关个人信息 |
| revenue、per_guest_spend、average_order_value | 可选，同口径人数用人均，同口径完成订单用订单均价 |
| financial_scope_aligned | 有财务互验时声明是否已对齐折扣、税费、渠道、退款等范围 |

不要用收入除固定均价生成 actual_value。当财务范围已经对齐且数量大于0时，检查 `abs(revenue/actual_value - 均价) <= max(0.5, abs(均价)*1%)`；不符排除该记录并说明。财务范围未对齐时先提示，不做错误的除法核验。去重用户数不套订单均价公式。

重复日期和混口径阻止输入；负数、分数计数和记录级冲突排除并说明。NaN、无穷大和重复JSON键拒绝。正常0保留，不根据数量大小删日。可用 orders/revenue/per_guest_spend 检查财务指纹重复但人数不同，单独出现只提示复核。

## 日历与目标营业状态

普通日历由程序生成：normal_weekday、friday、saturday、sunday。节假日、调休、停业、未知使用 statutory_holiday、adjusted_workday、closed、unknown。

calendar_overrides 中每项包含 calendar_day_type、source、known_at。节假日与调休还须有 `comparison_group`（同一可比节日/工作安排组），不能把不同节日仅因都叫假期就混起来。普通类型必须与真实星期一致；促销天气不得伪装日历类型。

target_status 每个目标日包含 status=open/closed/unknown。open和closed须有 source、known_at 且为数据截止前已知。未提供按unknown暂不预测。已确认closed显示“已确认停业”，数量0，不表示市场无需求；停业不是普通基线样本。日历停业与声明营业矛盾时阻止计算。

## 来源检查与事件

event_source_checks 每类至多一条，同类多个来源先形成覆盖汇总，原查询证据保存在notes。字段：

```text
event_type
connection_status: connected | unavailable | unauthorized | failed | not_configured
check_status: checked | partial | not_checked
scope_ids: 涉及的实际门店列表
channel / platform / slot_id: 本次查询覆盖的口径
query_start_at / query_end_at: 查询范围，结束不包含
checked_at / source / records_found
```

checked/partial 须有以上范围和时间。records_found为非负整数或null，表示该查询范围内去重后的逻辑事件数（含取消事件，不等于未经整理的网页行数）。查到的事件须整理到 operating_events；数量超过已提供事件时视为有未解决记录，不能判为完整。已提供对应事件却声称0条时拒绝。

完整覆盖需要五类均connected+checked、records_found已知、所有记录已说明、涵盖全部store_ids及本次平台与时段、查询时间覆盖对应历史/目标时段。历史与目标分别检查，不以一次不完整查询推断全范围无事件。

operating_events 每条必含：

```text
event_id / event_type / event_name
scope_ids / affected_channels / platforms / slot_ids
start_at / end_at
status: planned | confirmed | ongoing | completed | cancelled
expected_direction: increase | decrease | mixed | unknown
impact_mechanism / causal_group
evidence_quality: high | medium | low
source / known_at
```

event_subtype、details、historical_matches、co_occurring_event_ids、notes 可补充业务证据。platforms/slot_ids 可以使用 `*` 表示已核实影响所有成员；affected_channels必须明确列渠道。时间为左含右不含；取消事件不触发调整或历史排除。若事件只影响其他门店、渠道或时段，不应调整本次序列。

## 目标调整

每条 target_adjustments 必含七维口径、adjustment_id、target_date、event_ids、causal_group、method、value、basis、basis_detail、evidence_quality、source、known_at。

- method=rate：相对基础值比例，0.10表示增加10%，须大于-1；basis为matched_history或experiment。matched_history至少有sample_count>=2，且basis_detail说明可比性和推导，不接受单次事后观测直接外推。
- method=capacity_cap：本次计数口径的真实上限，非负；basis=verified_capacity，说明能力及分配依据。最终整数不能超过上限，例如90.7的上限最多为90个整数单位。
- method=net_increment：净增量，可负；basis=booking_net_increment，必须附net_components。

```json
{
  "confirmed_units": 20,
  "fulfillment_probability": 0.9,
  "baseline_included_units": 8,
  "displaced_units": 3
}
```

此例净增量为7，数字只演示公式。真实业务必须提供各项依据，不能为了通过校验填默认0或1。事件和调整都要有high/medium证据；known_at不晚于截止。所引用事件必须存在且适用于目标范围，事件因果组与调整一致，每日每组仅一次。

工具顺序：基础值乘独立比例之积，加已核实净增量，截到不小于0，最后限制到容量，再四舍五入且不超过整数容量。未形成数字调整的目标事件使结果暂定；不会默认事件影响为0或写成已经排除影响。

## 回测记录与区间

不接受裸残差数组作为区间依据。每条 backtest_residuals 包含七维口径，以及：

```text
model_version: channel-baseline-v3
forecast_mode: verified 或 provisional（须与当前结果模式一致）
reference_end_date / target_date
forecast_issued_at / actual_observed_at
predicted_value / actual_value / residual / source
```

- 跨度定义为目标营业日减当时参考截止日，与本次目标的跨度相同；次日、隔日、一周后不混用。
- 回测发布须在当时参考时段已结束、目标时段尚未开始之间；实际观察时间在目标时段结束之后、当前数据截止之前。
- residual必须等于实际减预测；同序列同一目标和参考截止的重复记录只计一个，不用重复记录凑8条。
- 口径、模型、模式、跨度、时间不匹配的残差排除并记录原因。至少8个有效残差才出经验10%/90%分位区间；否则上下限均null。
- 区间围绕点预测加经验残差，数量下限为0，有物理容量时区间也不超过该容量；并非保证达到某覆盖率的区间。对照方法未单独校准，不输出其区间。

## 选样、可信度和原日历权重

候选均须同七维口径、数据有效、非已知事件日、非承接受限日。先过滤特殊日，普通目标不使用节假日/调休/停业/未知历史。

1. 同星期有4个及以上，取最近最多8个。
2. 周五不足4个，只用已有周五，不借其他日。
3. 周六/日各自至少2个用自身同星期；不足2个可借双休日池，最高低可信、暂定。
4. 周一至四各自至少2个用自身同星期；不足2个可借周一至四池，最高低可信、暂定。
5. 特殊目标仅使用相同日历类型和comparison_group的有效历史；没有就暂不预测。
6. 未知事件日只可形成暂定基线，已确认事件日排除。

权重为 `(参考日期 - 候选开始日期).days + 1`；筛选后不重新编号。基础值是数量乘权重的和除权重之和。无调整时最终值为基础值ROUND_HALF_UP，不能另外凭感觉改数。

正式状态意味着当前输入和证据链完整，不承诺预测准确。可信度同时考虑样本与回测：同星期>=4才有高样本等级，2–3最高中，1个或跨日型借样为低；可用同跨度残差20个及以上允许高、8–19最高中、不足8最高低；任何暂定结果最高低。品牌汇总历史最高低。主窗口缺失或已排除日使结果暂定；扩大候选不掩盖缺失。

## 输出与可重算性

result.json 保存：schema_version、model_version、forecast_request、scope、input_quality_issues、reference_calendar、event_source_checks、operating_events、traffic_forecast、same_weekday_comparison_forecast、traffic_forecast_chart、summary、calculation_input。

- 每个预测日有 predicted_value、metric_label、unit、status、forecast_mode、confidence、reasons、baseline_raw、reference_days、adjustments_applied、prediction_low/high、residual_count、residual_exclusions、calculation_trace。
- reference_calendar 固定覆盖14个日历位置，含实际值、星期、类型、核验、事件状态、原权重及纳入目标；缺失为null。
- trace保留候选与使用日期、原权重、加权和、基础值、乘数、净增量、容量和舍入轨迹。中间的before_capacity_limit不是自动识别的潜在市场需求。
- status分forecasted、not_forecasted、confirmed_closed；forecast_mode保留verified、provisional、not_forecasted。确认停业属于确定状态，显示0并说明。
- 所有日期有效且指标可相加，才给forecast_total；部分可算时仅给partial_total，全部不可算时两者均null。相邻日变化不会跨过缺失日期。
- 图表取同一份预测序列；null画断点。对照仅在请求时存在，普通日须恰好4个有效无事件同星期样本，旧到新用1/2/3/4，特殊目标不偷用普通对照。
- validate-output会从calculation_input重算并比较全部结果。该校验保证数字与声明输入一致，不能证明现实世界的输入真实。保留本次数据出处与业务审核。

## 多店、多平台、多时段的汇总

工具一次只算一个序列，不自动推断不相交关系或分配共享容量。外层汇总需要满足：同指标/单位、时区、时间归属、计数规则和数据截止；门店/平台无重复，时段不重叠，所有成员明确列出。

- 去重用户数不可把各日/平台/时段直接相加。要预测合并范围的去重人数，先从有权限且能关联的真实数据获得该范围的去重历史，再独立建模；无法去重就说明。
- 完成订单、就餐人次也必须确认业务不重叠，补单和转店等已去重。全量合计等于相互排斥明细的已交付整数之和，不再另算一套全天数字；只有部分明细可算时叫部分小计。
- 覆盖全天必须列明覆盖的全部营业时段及空档；只提供午餐不能称为全天。跨零点时段避免与次日重复。
- 品牌任何门店事件覆盖不完整，汇总状态不得高于相关分项最弱状态。共享厨房/桌位上限需要证据分配，不能把总上限重复赋给各平台。
- 分项区间不能直接相加当总区间；总区间需要同聚合口径的回测。全天与餐段、人数与订单不能拼在同一条可加总曲线上。

## 本包渠道约定

本包仅接收 channel=delivery。metric默认为completed_orders（单）；用户明确要求且可核验时可用ordering_users（去重下单用户，人）或delivery_guests（实际服务人次，人次）。order_time、requested_delivery_time、completion_time分别表示按下单、要求送达或完成时段归属，不能混用。默认以用户已授权的外卖/订单/履约来源准备数据；经营日报不能拆出外卖时不拿堂食数据替代。

## 数值情景报告扩展

原schema=3.0、profile渠道限制、日期/事件/回测检查保持兼容。report_tool.py在外层调用这些规则后建立独立参考情景，金额、桌单、独立服务人次均有自己的历史和单位。用户要求参考影响时允许有标签的行业迁移/测试假设，不能写进原target_adjustments而宣称已核验。详见[扩展契约](report-data-contract.md)、[影响率](event-impact-calibration.md)和[HTML规格](html-report-spec.md)。
