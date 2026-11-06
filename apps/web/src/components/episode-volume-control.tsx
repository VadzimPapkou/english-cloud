"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MuteButton, VolumePopover, VolumeSlider } from "@videojs/react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Stock VideoSkin volume popover opens with delay: 200ms — feels laggy vs YouTube.
 * Replace it with the same primitives, zero open delay.
 */
export function EpisodeVolumeControl({ skinEl }: { skinEl: HTMLElement | null }) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!skinEl) return;

    let cancelled = false;
    let mount: HTMLElement | null = null;

    const place = () => {
      const stock = skinEl.querySelector(".video-controls-volume-button");
      if (!stock?.parentElement || cancelled) return;

      if (!mount) {
        mount = document.createElement("span");
        mount.dataset.episodeVolumeSlot = "";
        mount.style.display = "contents";
      }

      if (mount.nextElementSibling !== stock) {
        stock.parentElement.insertBefore(mount, stock);
      }

      setHost((prev) => (prev === mount ? prev : mount));
    };

    place();
    const observer = new MutationObserver(place);
    observer.observe(skinEl, { childList: true, subtree: true });

    return () => {
      cancelled = true;
      observer.disconnect();
      mount?.remove();
      setHost(null);
    };
  }, [skinEl]);

  if (!host) return null;

  return createPortal(
    <VolumePopover.Root openOnHover delay={0} closeDelay={50} side="top">
      <VolumePopover.Trigger
        render={
          <MuteButton
            className={cn(
              "media-button",
              "media-mute-button",
              "episode-volume-button",
            )}
          >
            <VolumeX
              className="media-button-icon media-mute-button-off-icon"
              aria-hidden
            />
            <Volume1
              className="media-button-icon media-mute-button-low-icon"
              aria-hidden
            />
            <Volume2
              className="media-button-icon media-mute-button-high-icon"
              aria-hidden
            />
          </MuteButton>
        }
      />
      <VolumePopover.Popup
        className={cn(
          "media-popup",
          "media-popup-safe-area",
          "media-popup-transition",
          "media-popup-surface",
          "media-volume-popover",
        )}
      >
        <VolumeSlider.Root
          className="media-slider media-volume-slider"
          orientation="vertical"
          thumbAlignment="edge"
        >
          <VolumeSlider.Track className="media-slider-track">
            <VolumeSlider.Fill className="media-slider-fill" />
          </VolumeSlider.Track>
          <VolumeSlider.Thumb className="media-slider-thumb media-volume-slider-thumb" />
        </VolumeSlider.Root>
      </VolumePopover.Popup>
    </VolumePopover.Root>,
    host,
  );
}
