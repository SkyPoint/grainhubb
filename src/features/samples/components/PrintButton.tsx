"use client";

import { Button } from "antd";
import { PrinterOutlined } from "@ant-design/icons";

export function PrintButton() {
  return (
    <Button icon={<PrinterOutlined aria-hidden />} onClick={() => window.print()}>
      Print
    </Button>
  );
}
