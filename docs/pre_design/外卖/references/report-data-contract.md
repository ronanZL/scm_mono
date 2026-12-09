# 报告扩展契约 report-1.0

原data-contract.md的schema=3.0、7维单序列规则继续适用。此契约描述外层完整报告，不把新字段混进旧forecast_tool的输入。

## 请求 report-request-1.0

| 字段 | 要求 |
|---|---|
| authorized | true，已授权使用本次数据；false拒绝 |
| report_mode / allow_reference_assumptions | reference_scenario / true；不能默认转换正式预测 |
| channels | dine_in、delivery之一或两者，非空不重复；联合须两套可用序列 |
| format | 与参考库format_sensitivity一致，例如中餐/火锅/日料/快餐 |
| forecast_start / forecast_end | 显式营业日，1–31天；默认任务处理者按用户日期确定 |
| reference_end_date / data_as_of | 同一版参考末日和含时区截止；原工具校验每个时段未开始及实绩已形成 |
| dataset_path | 相对请求文件的JSON或.json.gz路径 |
| series_bundle_path | 相对请求文件的原v3序列集合JSON或.json.gz路径 |
| priors_path | 相对请求文件的report-priors-1.0参考库 |
| event_cases | 目标event_id到case_id映射；每个适用事件必有，未知绑定拒绝 |
| booking_components | 团餐event_id对应净额组件及basis_note；非团餐可空对象 |
| allow_conditioned_reference | 布尔；false保持严格缺口，true另算明确条件参考 |
| reuse_slot_schedule_from_date | 可选、显式确认可沿用的已有target_status日期；不声明就不自动复制营业状态 |

路径解析以请求文件位置为准，不使用某位用户的Desktop/.qclaw/工作目录常量。联合报告的两套原工具需位于同级堂食/外卖目录；单渠道只需本包。

## Dataset

profile.store_name/store_id；synthetic明确数据性质；daily_reports、half_hour_records、operating_events。half_hour_records按business_date+start_minute唯一，至少：日期、start_minute/end_minute、slot_label、meal、原始实际计数及按分保存的营业额。同餐段标识应与series.slot一致。

- 堂食：dine_in_guests、dine_in_orders、dine_in_revenue_cents。
- 外卖：delivery_completed_orders、独立可核验delivery_service_guests、delivery_revenue_cents。
- 原始汇总需要实际来源/形成时间/经营阶段/口径证据；这些原v3质量字段在series_bundle中完整保留。不包含无关原始客户个人资料。
- daily_reports用于14天参考日历，须与分时互斥明细相加一致；金额币种和商家实收范围统一。
- operating_events父事件使用common-operating-events中的完整字段，known_at不晚于本版截止。周期性事件须在series中展开到实际生效时段，并保留parent_event_id。

## Series bundle

```json
{"dine_in":{"660":{"schema_version":"3.0","request":{},"history":[]}},"delivery":{"660":{"schema_version":"3.0","request":{},"history":[]}}}
```

这段只解释索引，不能直接执行；完整结构以demo_series.json.gz和原input.json为准。每个key是开始分钟，value是可被原工具prepare/forecast校验的完整同口径输入。报告层重新指定本版预测起止/截止、验证输出，不去掉数量可靠性、事件覆盖和容量标记。

## 参考库

assets/operating-event-priors.json：event_types、sources、cases、format_sensitivity。cases有case_id/type/subtype/name、强度scale、source_ids、historical_event_ids、prior_percent。prior_percent按堂食人次、堂食营业额、外卖人次、外卖完成单、外卖营业额5项保存；堂食桌单先验在本测试库假设同人次弹性，能获得桌单历史时独立校准。价格和团餐另有明确公式，不能当成所有事件通用固定比例。

sources说明原文指标与迁移边界。参考库里的事件ID是演示绑定，新数据必须替换。真实研究系数与业务假设不能在来源字段合并成“行业实测”。

## 结果 report-1.0

version=event-adjusted-reference-v3；report_mode=reference_scenario；保存数据性质、门店/业态/日期、source_sha256、sources、coefficient_library、historical_calibration、event_models、daily、half_hours、原baseline及14天日历。

- baseline保留原工具native序列、参考日/权重、原标准空缺与另行conditioned_reference。
- historical_calibration保存事件/渠道、n_event_days/independent_episode_count、逐事件日实际/正常均值、控制日期/时段、排除理由、比例。
- event_models保存case、因果组、目标覆盖、三指标比例、weekend_rates、来源、净额假设。
- half_hours和daily保存baseline/adjusted、各event effects、capacity_effect、rounding_effect；guest/order/revenue各自齐全。
- calculation_input是gzip-base64+SHA256，存重算所需聚合输入而非工具执行路径；不是加密，发布给第三方前确认数据范围授权。
- validate-output解压声明输入重新跑原基线、历史匹配、系数、调整、汇总并全量比较；它证明数值与输入一致，不证明现实输入真实性。

未知/冲突/缺有效基线不变成0。参考层不能凭行业比例造出无数据的基线；须先用原工具交付缺口，或获得授权的同条件参考。
