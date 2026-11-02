export type LocalMediaPayload = {
  videoUrl: string;
  subText: string;
  subName: string;
  title: string;
};

let current: LocalMediaPayload | null = null;

export function setLocalMedia(payload: LocalMediaPayload) {
  if (current?.videoUrl.startsWith("blob:")) {
    URL.revokeObjectURL(current.videoUrl);
  }
  current = payload;
}

export function getLocalMedia(): LocalMediaPayload | null {
  return current;
}

export function clearLocalMedia() {
  if (current?.videoUrl.startsWith("blob:")) {
    URL.revokeObjectURL(current.videoUrl);
  }
  current = null;
}

export function slugifyTitle(title: string) {
  const slug = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "watch";
}
