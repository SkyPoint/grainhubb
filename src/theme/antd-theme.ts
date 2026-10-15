import { theme, type ThemeConfig } from "antd";
import { brand } from "./tokens";

export type ThemeMode = "light" | "dark";

const base: ThemeConfig["token"] = {
  colorPrimary: brand.green,
  colorInfo: brand.green,
  colorSuccess: brand.leaf,
  colorWarning: brand.grain,
  colorLink: brand.green,
  colorError: "#cf1322",
  borderRadius: 10,
  fontFamily: "var(--font-poppins), system-ui, -apple-system, 'Segoe UI', sans-serif",
};

const light: ThemeConfig = {
  token: {
    ...base,
    colorTextBase: brand.forest,
    // Antd's default grey text is below WCAG AA contrast on our light backgrounds.
    colorTextSecondary: "#33433b",
    colorTextDescription: "#4a5a52",
    colorTextTertiary: "#4a5a52",
    colorTextPlaceholder: "#5b6b62",
  },
  components: {
    Button: { fontWeight: 500, controlHeightLG: 48 },
    Input: { controlHeightLG: 48 },
    Form: { labelHeight: 24, verticalLabelPadding: "0 0 6px", itemMarginBottom: 20 },
    Table: {
      headerBg: "#f6f9f7",
      borderColor: "#edf2ee",
      rowHoverBg: "#f0f8f1",
      cellPaddingBlock: 16,
    },
  },
};

/** Dark mode uses the brand Forest as the surface and Leaf as the interactive green. */
const dark: ThemeConfig = {
  algorithm: theme.darkAlgorithm,
  token: {
    ...base,
    colorPrimary: brand.leaf,
    colorInfo: brand.leaf,
    colorLink: brand.leaf,
    colorSuccess: brand.leaf,
    colorError: "#ff7875",
    colorBgBase: brand.forest,
    colorBgLayout: "#08201a",
    colorBgContainer: brand.forest,
    colorBgElevated: "#123a2c",
    colorBorder: "#265a45",
    colorBorderSecondary: "#1d4636",
    colorText: "#eaf3ec",
    colorTextSecondary: "#b6c9bd",
    colorTextDescription: "#8aa196",
    colorTextTertiary: "#8aa196",
    colorTextPlaceholder: "#7f978b",
  },
  components: {
    // Leaf-green buttons carry Forest text, which keeps contrast well above 4.5:1.
    Button: {
      fontWeight: 500,
      controlHeightLG: 48,
      primaryColor: brand.forest,
      primaryShadow: "none",
    },
    Input: { controlHeightLG: 48 },
    Form: { labelHeight: 24, verticalLabelPadding: "0 0 6px", itemMarginBottom: 20 },
    Table: {
      headerBg: "#123a2c",
      borderColor: "#1d4636",
      rowHoverBg: "#16412f",
      cellPaddingBlock: 16,
    },
  },
};

export const getAntdTheme = (mode: ThemeMode): ThemeConfig => (mode === "dark" ? dark : light);
