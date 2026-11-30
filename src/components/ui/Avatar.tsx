import type { CSSProperties } from "react";
import { imageUrl, initialsOf } from "@/lib/media";

interface Props {
  /** Cloudinary URL of the profile picture; initials are shown when it is missing. */
  src?: string | null;
  /** Used for the initials and the image's alt text. */
  name: string;
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** The picture is decorative when the name is printed next to it. */
  decorative?: boolean;
}

/** A round profile picture, or the person's initials on the brand gradient. */
export function Avatar({ src, name, size = 40, className, style, decorative }: Props) {
  const box: CSSProperties = {
    flex: "none",
    width: size,
    height: size,
    borderRadius: "50%",
    overflow: "hidden",
    display: "grid",
    placeItems: "center",
    background: "linear-gradient(135deg, #2e7d32, #1f6a2a)",
    color: "#fff",
    fontWeight: 600,
    fontSize: Math.max(10, Math.round(size * 0.36)),
    ...style,
  };
  return (
    <span className={className} style={box} data-testid="avatar" aria-hidden={decorative}>
      {src ? (
        // Cloudinary already resizes and picks the format (f_auto,q_auto); next/image would re-encode.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={imageUrl(src, "avatar")}
          alt={decorative ? "" : `${name} profile picture`}
          width={size}
          height={size}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        initialsOf(name)
      )}
    </span>
  );
}
