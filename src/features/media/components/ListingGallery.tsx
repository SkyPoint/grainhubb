"use client";

import { Image } from "antd";
import { imageUrl } from "@/lib/media";

interface Props {
  photos: { id: string; url: string }[];
  title: string;
}

/** Listing photos: a large cover and a row of thumbnails, each opening a full-size preview. */
export function ListingGallery({ photos, title }: Props) {
  if (!photos.length) return null;
  const [cover, ...rest] = photos;
  return (
    <div data-testid="listing-gallery" style={{ display: "grid", gap: 10 }}>
      <Image.PreviewGroup>
        <Image
          src={imageUrl(cover.url, "card")}
          preview={{ src: imageUrl(cover.url, "full") }}
          alt={`${title} - photo 1`}
          width="100%"
          style={{ aspectRatio: "16 / 10", objectFit: "cover", borderRadius: 12, maxHeight: 420 }}
        />
        {rest.length > 0 && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {rest.map((p, i) => (
              <Image
                key={p.id}
                src={imageUrl(p.url, "thumb")}
                preview={{ src: imageUrl(p.url, "full") }}
                alt={`${title} - photo ${i + 2}`}
                width={96}
                height={96}
                style={{ objectFit: "cover", borderRadius: 8 }}
              />
            ))}
          </div>
        )}
      </Image.PreviewGroup>
    </div>
  );
}
