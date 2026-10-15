"use client";

import { useState, type ReactNode } from "react";
import { ConfigProvider, App as AntApp } from "antd";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getAntdTheme, type ThemeMode } from "@/theme/antd-theme";
import { ThemeProvider, useTheme } from "./ThemeProvider";

function ThemedAntd({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  return <ConfigProvider theme={getAntdTheme(theme)}>{children}</ConfigProvider>;
}

export function AppProviders({
  initialTheme,
  children,
}: {
  initialTheme: ThemeMode;
  children: ReactNode;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: 1 },
        },
      }),
  );

  return (
    <ThemeProvider initial={initialTheme}>
      <AntdRegistry>
        <ThemedAntd>
          <AntApp>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
          </AntApp>
        </ThemedAntd>
      </AntdRegistry>
    </ThemeProvider>
  );
}
