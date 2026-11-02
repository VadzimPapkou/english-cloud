/** Painted media rect inside a container when using object-fit: contain (centered). */
export type VideoContentBox = {
  left: number;
  top: number;
  width: number;
  height: number;
  /** Distance from container bottom to content bottom. */
  bottom: number;
  right: number;
};

/**
 * YouTube-style caption geometry: cues sit on the real picture, not in the
 * letterbox / pillarbox that object-fit: contain leaves around it.
 */
export function getContainContentBox(
  containerW: number,
  containerH: number,
  mediaW: number,
  mediaH: number,
): VideoContentBox | null {
  if (containerW <= 0 || containerH <= 0 || mediaW <= 0 || mediaH <= 0) {
    return null;
  }

  const containerRatio = containerW / containerH;
  const mediaRatio = mediaW / mediaH;

  let width: number;
  let height: number;
  if (mediaRatio > containerRatio) {
    // Wider than the box → letterbox (bars top/bottom).
    width = containerW;
    height = containerW / mediaRatio;
  } else {
    // Taller / narrower → pillarbox (bars left/right).
    height = containerH;
    width = containerH * mediaRatio;
  }

  const left = (containerW - width) / 2;
  const top = (containerH - height) / 2;

  return {
    left,
    top,
    width,
    height,
    bottom: containerH - top - height,
    right: containerW - left - width,
  };
}
