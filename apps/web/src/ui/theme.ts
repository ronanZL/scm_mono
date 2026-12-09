import type { ThemeConfig } from "antd";
export const theme: ThemeConfig = {
  token: {
    colorPrimary: "#1677ff",
    colorText: "#1f1f1f",
    colorBgLayout: "#f0f1f2",
    borderRadius: 12,
    controlHeight: 48,
    fontSize: 14,
    fontFamily:
      '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Helvetica Neue",Arial,"Noto Sans",sans-serif',
  },
  components: {
    Button: {
      controlHeight: 48,
      borderRadius: 12,
      fontSize: 16,
      primaryShadow: "none",
      defaultShadow: "none",
    },
    Table: {
      headerBg: "#ffffff",
      headerSplitColor: "transparent",
      cellPaddingBlock: 12,
      cellPaddingInline: 12,
      headerBorderRadius: 8,
      borderColor: "#eaecef",
    },
    Pagination: { itemSize: 32, borderRadius: 8 },
    Input: { paddingInline: 12 },
    Select: { optionSelectedBg: "#eaf3ff" },
    Modal: { borderRadiusLG: 16 },
  },
};
