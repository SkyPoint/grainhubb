"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Popconfirm, Space } from "antd";
import { CameraOutlined, DeleteOutlined } from "@ant-design/icons";
import { Avatar } from "@/components/ui/Avatar";
import { ACCEPTED_IMAGE_TYPES } from "@/lib/media";
import { removeAvatarAction, setAvatarAction } from "@/features/profiles/actions";
import { uploadImage } from "../upload";

interface Props {
  name: string;
  avatarUrl: string | null;
  /** False when Cloudinary is not configured: the picture is shown but cannot be changed. */
  enabled: boolean;
}

/** Profile picture with upload / change / remove. The file goes straight to Cloudinary. */
export function AvatarUploader({ name, avatarUrl, enabled }: Props) {
  const router = useRouter();
  const { message } = App.useApp();
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(avatarUrl);
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  async function onPick(file: File | undefined) {
    if (!file) return;
    setBusy("upload");
    try {
      const uploaded = await uploadImage(file, "avatars");
      const saved = await setAvatarAction({ asset: uploaded });
      if (!saved.ok) throw new Error(saved.error);
      setUrl(saved.data.url);
      message.success("Profile picture updated");
      router.refresh();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Upload failed. Please try again.");
    } finally {
      setBusy(null);
      if (input.current) input.current.value = "";
    }
  }

  async function onRemove() {
    setBusy("remove");
    const res = await removeAvatarAction();
    setBusy(null);
    if (!res.ok) return void message.error(res.error);
    setUrl(null);
    message.success("Profile picture removed");
    router.refresh();
  }

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14 }} data-testid="avatar-uploader">
      <Avatar src={url} name={name} size={72} />
      {enabled && (
        <Space orientation="vertical" size={6}>
          <input
            ref={input}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES}
            hidden
            aria-label="Profile picture file"
            data-testid="avatar-input"
            onChange={(e) => void onPick(e.target.files?.[0])}
          />
          <Button
            size="small"
            icon={<CameraOutlined />}
            loading={busy === "upload"}
            disabled={busy !== null}
            onClick={() => input.current?.click()}
          >
            {url ? "Change photo" : "Upload photo"}
          </Button>
          {url && (
            <Popconfirm
              title="Remove your profile picture?"
              okText="Remove"
              onConfirm={() => void onRemove()}
            >
              <Button
                size="small"
                type="text"
                danger
                icon={<DeleteOutlined />}
                loading={busy === "remove"}
                disabled={busy !== null}
              >
                Remove
              </Button>
            </Popconfirm>
          )}
        </Space>
      )}
    </div>
  );
}
