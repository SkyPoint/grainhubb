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
    borderRadius: 8,
    fontFamily: "var(--font-poppins), system-ui, -apple-system, 'Segoe UI', sans-serif",
  },
  components: {
    Layout: { headerBg: brand.forest, siderBg: brand.forest, triggerBg: brand.green },
    Menu: {
      darkItemBg: brand.forest,
      darkSubMenuItemBg: brand.forest,
      darkItemSelectedBg: brand.green,
    },
    Button: { fontWeight: 500 },
    Table: { headerBg: "#F1F6F2" },
  },
};
