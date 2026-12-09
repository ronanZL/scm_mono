# 基线工具与事件报告工具

Python3.10+及可用IANA时区数据；全部Python计算/HTML/MD/CSV生成只用标准库，不登录平台、不联网抓取数据。

## 原v3单序列工具（保持兼容）

forecast_tool.py、profile.json、self_test.py、examples/input.json保持原输入和行为。一次一个7维口径；原v3输入输出校验、14/56天窗口、原日历权重、正式调整和残差规则不变。

```bash
python3 -B scripts/forecast_tool.py validate-input examples/input.json
python3 -B scripts/forecast_tool.py forecast examples/input.json --output /tmp/baseline.json
python3 -B scripts/forecast_tool.py validate-output /tmp/baseline.json
python3 -B scripts/forecast_tool.py render /tmp/baseline.json --markdown /tmp/baseline.md --html /tmp/baseline.html
python3 -B scripts/forecast_tool.py self-test
```

## 新完整报告工具

- report_tool.py：读取请求、重算、校验、发布同版HTML/MD/CSV。
- baseline_adapter.py：逐渠道/时段调用原v3、独立服务人次/桌单、原标准缺口与可选条件参考、同批收入参考。
- event_model.py：严格同星期事件校准、参考先验、预约净额、叠加与贡献/取整。
- report_renderer.py：双曲线、事件时间线、独立事件切换、半小时/餐段/日汇总、参考库及来源。
- report_self_test.py：当前结果重现及真实业务边界测试。
- assets/operating-event-priors.json：四业态、五类、23子类、35情景的来源/先验快照；不是中国餐饮实测通用系数。
- examples/report_request.json、demo_dataset.json.gz、demo_series.json.gz、golden_expected.json：完全模拟的可移植演示与已生成数值验收快照。

命令见 [报告工作流](report-workflow.md)。CLI退出0成功，2为数据/模式/计算不合格。参考情景必须显式许可；原v3正式预测不会因新脚本而自动允许经验比例。

## 输出和复算

build的output由用户指定；render输出目录独立指定，避免污染技能文件。render先从calculation_input重跑全部计算，验证没有手改点值后才生成同版HTML/MD/独立表。路径相对请求文件或脚本位置，没有个人工作目录常量。

JSON记录是唯一数字来源。渲染层不能重写模型数值。目录内的原input.json仍是原v3示例，新报告请求使用report-request-1.0，详见 [扩展契约](report-data-contract.md)。

## 维护

更改计算公式时同步版本、契约、参考库和自测；不只修改文案让未实现功能看似支持。demo黄金值只用于当前模拟门店，改业务假设应新建期望并说明理由，而不是用刚生成值自动“校验自己”。

原v2 `.pyz`说明已由实际.py源码替代；本扩展不会把v2字段改名后假装口径已对齐。新版不自动下载安装技能，不修改经营后台/排班/采购。用户需要安装或外部写入时按其明确授权另处理。
