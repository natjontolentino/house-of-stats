"use client";

import { useEffect, useState } from "react";
import { avatarColor, initialsOf } from "../lib/avatar";

/**
 * Circular player avatar: the uploaded photo when there is one, otherwise (or
 * if the image fails to load) initials on a colour derived from the name. The
 * initials circle always renders underneath, so a broken or slow image never
 * leaves a hole or a broken-image icon.
 */
export function PlayerAvatar({
  name,
  photoUrl,
  size = 32,
  ring,
}: {
  name: string;
  photoUrl?: string | null;
  size?: number;
  /** Optional ring colour, e.g. to set the avatar off a dark background. */
  ring?: string;
}) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoUrl]);

  return (
    <span
      aria-hidden="true"
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flex: "none",
        width: size,
        height: size,
        borderRadius: "50%",
        overflow: "hidden",
        background: avatarColor(name),
        color: "white",
        fontSize: Math.max(10, Math.round(size * 0.38)),
        fontWeight: 700,
        letterSpacing: "0.02em",
        lineHeight: 1,
        boxShadow: ring ? `0 0 0 2px ${ring}` : undefined,
        verticalAlign: "middle",
      }}
    >
      {initialsOf(name)}
      {photoUrl && !failed && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photoUrl}
          alt=""
          width={size}
          height={size}
          loading="lazy"
          onError={() => setFailed(true)}
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover" }}
        />
      )}
    </span>
  );
}
