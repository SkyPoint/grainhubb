"use client";

import { useEffect, useRef } from "react";

/** Seconds over which the end of each pass dissolves into the opening frame. */
const FADE_SECONDS = 1.2;

/**
 * The hero footage on a seamless loop. A plain `loop` cuts from the last frame straight to the first,
 * which shows as a jump. Instead the video fades out over its final second onto the still of its
 * opening frame (rendered underneath), restarts, and fades back in, so the replay reads as a dissolve.
 */
export function HeroVideo({
  src,
  poster,
  className,
}: {
  src: string;
  poster: string;
  className: string;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const onTime = () => {
      if (!v.duration) return;
      const ending = v.currentTime > v.duration - FADE_SECONDS;
      // Set the attribute directly: this runs several times a second and needs no re-render.
      if (ending) v.dataset.fade = "out";
      else delete v.dataset.fade;
    };
    v.addEventListener("timeupdate", onTime);
    return () => v.removeEventListener("timeupdate", onTime);
  }, []);

  return (
    <video
      ref={ref}
      className={className}
      autoPlay
      muted
      loop
      playsInline
      preload="metadata"
      poster={poster}
      aria-hidden
      tabIndex={-1}
    >
      <source src={src} type="video/mp4" />
    </video>
  );
}
