# CC FE Kit 文档源码接入记录

日期：2026-12-01。正式包名、registry、发布入口、源码仓库均不可得；用户已说明没有这些信息。本轮采用文档公开源码的本地快照，保持组件 API 和 Booming 设计要求，不称为正式 Kit npm 包。

## 来源

- https://cc-fe-kit-doc.menusifudev.com/components/button
- 同站的 modal、input、inputnumber、select、select-filter、searchinput、splitter、tag、alert、empty、datepicker、text、tooltip 页面。
- 文档公开元数据：`https://cc-fe-kit-doc.menusifudev.com/meta__components.63fab616.async.js`。
- 通过 Acorn 只解析源码字符串，未执行远程 bundle；34 个文件的模块映射见 `kit-source-manifest.json`。
- 文档示例依赖：React 18.3.1、antd 5.29.1、@ant-design/icons 6.1.0、clsx 2.1.1。本项目锁定这些版本并提供 package-lock.json。

## 使用边界

Button、Modal、Input、InputNumber、Select、SelectFilter、SearchInput、DatePicker、Splitter、Tag、Alert、Empty 均从文档源码快照导入。业务页面只能通过 `src/ui` 引入。

文档未提供独立 Table/Form/Pagination/Drawer/Segmented/ConfigProvider 实现，统一采用同版本 antd 能力，不引入第二套 UI 库。当前柱状图是本地 CSS 展示组件，不依赖外部图表服务。

## 本地适配清单

1. 原文档源码引用 `theme/tokens/variables.less`，未公开该文件；本地提供品牌蓝及 soft 状态变量，并在 `src/ui/theme.ts` 配置 Booming 参数。不能保证与未公开完整主题逐 token 一致。
2. Select 示例依赖树将 custom-select 的 Less 路径展平；本地复制到实际相对导入路径，不修改其样式内容。
3. Empty 引用的 `noneData.png` 未在源码依赖中提供；保留 Empty 组件结构，替换为底层 antd 的内置简洁空状态图，不伪称原站图片。
4. Modal 保持 onClose/onConfirm/confirmDisabled 等文档接口，增加对话框标题可访问标识和关闭按钮名称。
5. SelectFilter 保持视觉/API，增加键盘 Enter/Space/Escape、tabIndex 和选择器可访问名称；避免把可点击 div 留作纯鼠标操作。
6. DatePicker 增加 aria-label 透传，关闭禁用时的清除操作；范围筛选使用 Form.Item 上下文，详情显式传入 disabled，确保已审核发票不可修改日期。
7. 原组件源码不作为本项目 lint 风格目标，但参与 TypeScript 和构建检查；项目业务代码独立 lint。

暂未验证完整组件库主题、所有变体和正式包兼容性。未来拿到正式包时，从统一 UI 入口切换，再以当前样板页回归。不要重新运行研究提取脚本后直接覆盖以上本地补丁。

## Booming 列表样式校准（2026-12-01）
保留 Kit 组件来源和交互；SelectFilter 增加可覆盖的 CSS 变量用于 14px 字号、12px 内边距和 8% 灰底，默认值不变。Tooltip 明确 iconPosition=null 时以子元素为触发器，避免额外问号。日期筛选由 Kit Button、Kit DatePicker 和 antd Popover 组合；分页使用现有 antd Pagination 并设为 32px。

## 每日摘要页面
复用 Kit DatePicker、Button、Tag、Alert 与统一入口的 Table、Drawer、Form；未添加新组件库。来源抽屉采用快照/当前值并列呈现，历史版本用链接保留路由。页面采用已有白底卡片与主题参数，本轮浏览器视觉验收因旧工作目录失效尚未完成。
