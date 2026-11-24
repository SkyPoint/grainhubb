import { Tag, Tooltip } from "antd";
import type { SpecStatus } from "@/lib/constants/enums";
import { SPEC_STATUS_COLOR, SPEC_STATUS_HELP, SPEC_STATUS_LABEL } from "@/lib/constants/labels";

/** Always shows how a listing's specifications are backed, so buyers never have to guess. */
export function SpecStatusTag({ status }: { status: SpecStatus }) {
  return (
    <Tooltip title={SPEC_STATUS_HELP[status]}>
      <Tag
        color={SPEC_STATUS_COLOR[status]}
        data-testid="spec-status"
        style={{ marginInlineEnd: 0 }}
      >
        {SPEC_STATUS_LABEL[status]}
      </Tag>
    </Tooltip>
  );
}
