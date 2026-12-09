---
name: forecast-delivery-traffic
description: 基于同口径餐饮外卖历史、五类经营事件和接待履约条件预测客流；支持每日、餐段、分时段以及客流、订单、营业额对照报告。用户允许时用可追溯历史和行业参考生成数值情景，输出HTML、Markdown与独立四业态影响表；不把参考假设当行业实测或正式因果。
---

# 外卖客流与经营事件报告

默认口径为外卖完成订单completed_orders，单位单；服务人次必须有独立核验记录，不能从订单、餐具或餐品份数换算。使用用户已授权且可用的来源，沿用指定门店/业态/日期；未接入来源不能说已经核验。

## 先分清预测模式

- 正式/暂定单序列：原forecast_tool.py及v3契约，只有独立可审计证据才形成数字调整。
- 用户要求每项事件的数字影响、行业参考、模拟或如果情景：明确reference_scenario及假设许可；本店可比历史优先，其次研究原值，再次有来源和强度条件的参考假设。不要把所有事件都交付为“待量化”，也不捏造历史样本/行业结论。
- 未授权假设或无基线时不靠系数造数据；保留原缺口和可支持的部分结果。

## 按工作读取

- 口径与业务：[业务场景](references/business-scenarios.md)。
- 事件事实/因果组：[五类事件](references/common-operating-events.md)。
- 历史影响率、行业迁移、净预约和叠加：[系数校准](references/event-impact-calibration.md)。
- 原v3数据：[数据约定](references/data-contract.md)；完整报告：[扩展契约](references/report-data-contract.md)。
- 具体执行：[工具说明](references/forecast_tool.md)和[报告工作流](references/report-workflow.md)。
- 交付当前要求的版式/交互：[HTML规格](references/html-report-spec.md)。选参考值时读[参考库与来源](references/coefficient-library.md)，不默认将演示参数应用到另一家店。

## 执行要点

确认门店、业态、渠道、指标、平台、时间归属、完整数据截止及营业状态。只补缺少且影响结果的信息；用户指定日期优先。默认次日至未来7天。

历史保留14天主窗口、最多56天候选，原日历权重不重编号。历史口径、观察时间、真实性和经营阶段先核验；零、缺失、停业、承接受限分开。原基线的“未知事件暂定参考”与单事件影响率的严格无其他事件控制组不能混用。

影响率按相同营业日、同完整事件时段、无其他同渠道事件的实际与正常均值计算；记录控制日、剔除理由、有效事件日和独立事件期。金额与客流分别取系数，年度同比必须有去年的同口径记录。

参考情景的每个目标事件绑定case与来源，落实渠道/餐段/强度；同因果组只应用一次。净团餐先扣已含及挤出，容量最后处理；共享厨房不重复分配。未受限标准没有样本时保留null，另行条件参考必须显式许可并独立标注。

HTML和MD均由同版验证JSON渲染，展示基线/事件后值、客流和收入双曲线、事件贡献、独立事件对照、分时段、历史匹配及来源；另给四业态独立表。每日/餐段从互斥半小时相加，单位不混，敏感性范围不冒充置信区间。

## 可执行演示与验收

```bash
python3 -B scripts/report_tool.py build examples/report_request.json --output /tmp/restaurant-report/report_result.json
python3 -B scripts/report_tool.py validate-output /tmp/restaurant-report/report_result.json
python3 -B scripts/report_tool.py render /tmp/restaurant-report/report_result.json --output-dir /tmp/restaurant-report --channel delivery
python3 -B scripts/forecast_tool.py self-test
python3 -B scripts/report_self_test.py
```

联合报告需要同级两包及两渠道授权；单渠道请求只声明本渠道。演示历史与证据都是模拟，不安装技能、不接入后台。验收标准见[acceptance.md](references/acceptance.md)。浏览器未能视觉验收时如实说明。

原v3残差仍须同跨度、同口径至少8个才给区间；参考层没有另验证残差时不造区间。只生成分析和报告，不自动改活动、价格、营业状态、排班或采购。
