"use client";

import { useEffect, useRef, useState } from "react";
import { App, Button, Tooltip } from "antd";
import {
  DeleteOutlined,
  LeftOutlined,
  LoadingOutlined,
  PlusOutlined,
  RightOutlined,
} from "@ant-design/icons";
import { ACCEPTED_IMAGE_TYPES, MAX_LISTING_PHOTOS, imageUrl } from "@/lib/media";
import { uploadImage } from "../upload";

/** A photo in the form: saved ones carry only publicId + url; fresh uploads add version + signature. */
export interface FormPhoto {
  publicId: string;
  url: string;
  version?: number;
  signature?: string;
}

interface Props {
  value?: FormPhoto[];
  onChange?: (photos: FormPhoto[]) => void;
  /** Lets the form hold its submit button while photos are still uploading. */
  onBusyChange?: (busy: boolean) => void;
}

const tile: React.CSSProperties = {
  position: "relative",
  width: 112,
  height: 112,
  borderRadius: 10,
  overflow: "hidden",
  border: "1px solid var(--gh-border)",
  background: "var(--gh-surface-2, rgba(0,0,0,0.03))",
};

/**
 * Up to six photos of the lot. Files upload to Cloudinary as soon as they are picked; the first
 * photo is the cover buyers see on the marketplace card, and the arrows reorder them.
 */
export function ListingPhotosField({ value = [], onChange, onBusyChange }: Props) {
  const { message } = App.useApp();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(0);
  // Uploads finish after later edits (a removal, a reorder): append to the list as it is THEN.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  }, [value]);
  const left = MAX_LISTING_PHOTOS - value.length - pending;

  async function onPick(files: FileList | null) {
    const picked = Array.from(files ?? []).slice(0, Math.max(0, left));
    if (input.current) input.current.value = "";
    if (!picked.length) return;
    if ((files?.length ?? 0) > picked.length) {
      message.warning(`A listing can have at most ${MAX_LISTING_PHOTOS} photos.`);
    }
    setPending((n) => n + picked.length);
    onBusyChange?.(true);
    const results = await Promise.allSettled(picked.map((f) => uploadImage(f, "listings")));
    const added: FormPhoto[] = [];
    for (const r of results) {
      if (r.status === "fulfilled") added.push(r.value);
      else message.error(r.reason instanceof Error ? r.reason.message : "Upload failed");
    }
    setPending((n) => n - picked.length);
    onBusyChange?.(false);
    if (added.length) {
      const next = [...latest.current, ...added].slice(0, MAX_LISTING_PHOTOS);
      latest.current = next;
      onChange?.(next);
    }
  }

  const move = (i: number, by: number) => {
    const next = [...value];
    const [p] = next.splice(i, 1);
    next.splice(i + by, 0, p);
    onChange?.(next);
  };

  return (
    <div data-testid="listing-photos-field">
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        {value.map((p, i) => (
          <div key={p.publicId} style={tile} data-testid="listing-photo-tile">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={imageUrl(p.url, "thumb")}
              alt={`Listing photo ${i + 1}`}
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
            {i === 0 && (
              <span
                style={{
                  position: "absolute",
                  left: 6,
                  top: 6,
                  padding: "1px 6px",
                  borderRadius: 6,
                  fontSize: 11,
                  background: "rgba(0,0,0,0.6)",
                  color: "#fff",
                }}
              >
                Cover
              </span>
            )}
            <div
              style={{
                position: "absolute",
                insetInline: 0,
                bottom: 0,
                display: "flex",
                justifyContent: "space-between",
                background: "rgba(0,0,0,0.55)",
              }}
            >
              <Button
                size="small"
                type="text"
                aria-label={`Move photo ${i + 1} earlier`}
                icon={<LeftOutlined style={{ color: "#fff" }} />}
                disabled={i === 0}
                onClick={() => move(i, -1)}
              />
              <Tooltip title="Remove photo">
                <Button
                  size="small"
                  type="text"
                  aria-label={`Remove photo ${i + 1}`}
                  icon={<DeleteOutlined style={{ color: "#fff" }} />}
                  onClick={() => onChange?.(value.filter((_, j) => j !== i))}
                />
              </Tooltip>
              <Button
                size="small"
                type="text"
                aria-label={`Move photo ${i + 1} later`}
                icon={<RightOutlined style={{ color: "#fff" }} />}
                disabled={i === value.length - 1}
                onClick={() => move(i, 1)}
              />
            </div>
          </div>
        ))}
        {Array.from({ length: pending }, (_, i) => (
          <div
            key={`pending-${i}`}
            style={{ ...tile, display: "grid", placeItems: "center" }}
            data-testid="listing-photo-uploading"
          >
            <LoadingOutlined aria-label="Uploading" />
          </div>
        ))}
        {left > 0 && (
          <button
            type="button"
            onClick={() => input.current?.click()}
            style={{
              ...tile,
              borderStyle: "dashed",
              cursor: "pointer",
              display: "grid",
              placeItems: "center",
              color: "var(--gh-text-2)",
              font: "inherit",
            }}
          >
            <span>
              <PlusOutlined />
              <div style={{ fontSize: 12, marginTop: 4 }}>Add photos</div>
            </span>
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={ACCEPTED_IMAGE_TYPES}
        multiple
        hidden
        aria-label="Listing photo files"
        data-testid="listing-photos-input"
        onChange={(e) => void onPick(e.target.files)}
      />
      <div style={{ color: "var(--gh-text-2)", fontSize: 12, marginTop: 6 }}>
        Up to {MAX_LISTING_PHOTOS} photos, 10 MB each (JPG, PNG, WebP or HEIC). The first photo is
        the cover.
      </div>
    </div>
  );
}
