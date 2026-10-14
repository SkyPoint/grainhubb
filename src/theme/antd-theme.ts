import type { ThemeConfig } from "antd";
import { brand } from "./tokens";

export const antdTheme: ThemeConfig = {
  token: {
    colorPrimary: brand.green,
    colorInfo: brand.green,
    colorSuccess: brand.leaf,
    colorWarning: brand.grain,
    colorLink: brand.green,
    colorTextBase: brand.forest,
    // Antd's default grey text is below WCAG AA contrast on our light backgrounds.
    colorTextSecondary: "#33433b",
    colorTextDescription: "#4a5a52",
    colorTextTertiary: "#4a5a52",
    colorTextPlaceholder: "#5b6b62",
    colorError: "#cf1322",
    borderRadius: 10,
    fontFamily: "var(--font-poppins), system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  components: {
    Layout: { headerBg: brand.forest, siderBg: brand.forest, triggerBg: brand.green },
    Menu: {
      darkItemBg: brand.forest,
      darkSubMenuItemBg: brand.forest,
      darkItemSelectedBg: "rgba(242, 178, 34, 0.16)",
      darkItemSelectedColor: brand.grain,
      darkItemHoverBg: "rgba(255, 255, 255, 0.08)",
      darkItemColor: "rgba(255, 255, 255, 0.85)",
      itemBorderRadius: 10,
      itemHeight: 46,
      itemMarginInline: 12,
      itemMarginBlock: 4,
      iconSize: 17,
    },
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
