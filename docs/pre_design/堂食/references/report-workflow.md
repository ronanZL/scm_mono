# 事件数值化报告工作流

本扩展用于用户要求看到事件对客流、订单、营业额的具体影响及曲线。原 `forecast_tool.py` 仍执行 v3 严格单序列预测；`report_tool.py` 执行明确假设的报告层，不降低原工具的证据门槛。

## 选择执行层

- 仅需正式/暂定单指标预测：沿用原 v3 输入、校验、计算和渲染。
- 用户允许行业参考、模拟或“如果发生某事件”的数值情景：使用 `reference_scenario`，显式设置 `allow_reference_assumptions=true`。每个目标事件绑定参考库 case_id；不存在独立历史时说明数值来源和假设，不全部留“待量化”。
- 未授权数值假设：不自动切换到情景层，不把行业经验提交为 v3 的已核验证据。

## 一次生成完整报告

从本技能目录运行，将生成物写到任务输出目录。联合演示需要同级保留 `堂食/` 和 `外卖/` 两个文件夹。单渠道数据将请求 channels 改为本渠道；联合报告必须已有两渠道数据授权。

```bash
python3 -B scripts/report_tool.py build examples/report_request.json --output /tmp/restaurant-report/report_result.json
python3 -B scripts/report_tool.py validate-output /tmp/restaurant-report/report_result.json
python3 -B scripts/report_tool.py render /tmp/restaurant-report/report_result.json --output-dir /tmp/restaurant-report
python3 -B scripts/report_self_test.py
```

默认输出：对应渠道的 `堂食预测.html/.md`、`外卖预测.html/.md`、`总览.html`、`report_result.json` 和独立 `经营事件影响参考表.csv`。`render --channel dine_in` 或 `--channel delivery` 只发布选定渠道的报告；总览只链接实际生成文件。CSV 的比例为数值小数，0.10表示10%；用户要求XLSX时用同一 coefficient_library 和历史匹配结果生成工作簿，不将CSV改后缀冒充Excel。

## 换成另一家店、日期或业态

1. 复制 report_request.json 到任务工作目录，替换数据路径、forecast_start/end、reference_end_date、data_as_of、channels 和 format。
2. dataset_path 提供门店、分时原始汇总、逐日汇总与事件。series_bundle_path 提供各渠道各时段的原 v3 输入；真实来源不可写成模拟证据。每个计数和收入须与 dataset 同源一致。
3. priors_path 可指向本包测试库的复制件。它是参考起点，HIST/USER来源、案例历史事件绑定、业态灵敏度都要按本次任务改写；不能称为中国餐饮四业态统一实测标准。
4. event_cases 逐项绑定本次目标事件编号。绑定机制、强度、时段和因果组；活动已取消不应用。不支持的事件先添加有明确来源/假设的case，而不是绑定一个不相关事件。
5. 团餐给 booking_components：确认量、兑现概率、正常已含、挤出、净桌单和 basis_note。只有确认人数不足以确定净增；没有实测的组件在情景中标为假设。
6. 确认营业状态。reuse_slot_schedule_from_date 是演示中显式授权沿用已知时段安排的选项；真实排班不一致时删除，逐日提供原 v3 target_status。未知状态不能默认开店。
7. 如果原标准某时段没有可比样本，先保留缺口。用户允许条件参考时才设 allow_conditioned_reference=true；可用无事件且仅承接受限的同星期已完成量另建参考，不抹掉原标记。

参考层要求覆盖目标期间的完整时段基线，缺少基线或外卖独立服务人次历史会返回错误，不靠系数凑齐数据。原 v3 可继续交付受影响指标的缺口或部分小计。输出支持1–31天；不能把没结束/已开始的时段冒充未来完整时段。

## 可重算与交付

JSON是唯一数字来源。原始计算输入以gzip-base64及SHA256保存在结果中（压缩不是加密），渲染前完整重算。保留业务所需聚合输入，不夹带无关客户个人资料。HTML、MD、CSV须同版，不能再链接内容过时的MD却宣称数字一致。

完成后核对同版JSON、事件贡献、营业额口径、单位、链接和交互。浏览器允许时做视觉验收；访问被限制时如实报告，只做允许的离线检查，不换渠道绕过限制。详见 [验收](acceptance.md)。
