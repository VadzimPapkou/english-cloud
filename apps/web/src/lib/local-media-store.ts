import {
  getUploadedVideo,
  type UploadedVideoRecord,
} from "@/lib/upload-library-db";

export type LocalMediaPayload = {
  id: string;
  videoUrl: string;
  subText: string;
  subName: string;
  title: string;
};

let current: LocalMediaPayload | null = null;

export function setLocalMedia(payload: LocalMediaPayload) {
  if (
    current?.videoUrl.startsWith("blob:") &&
    current.videoUrl !== payload.videoUrl
  ) {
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

/** Activate a saved upload for playback (creates a blob: URL). */
export function activateUploadedRecord(
  record: UploadedVideoRecord,
): LocalMediaPayload {
  const videoUrl = URL.createObjectURL(record.videoBlob);
  const payload: LocalMediaPayload = {
    id: record.id,
    videoUrl,
    subText: record.subText,
    subName: record.subName,
    title: record.title,
  };
  setLocalMedia(payload);
  return payload;
}

/** Prefer in-memory media; otherwise load from IndexedDB by id. */
export async function resolveLocalMedia(
  id: string,
): Promise<LocalMediaPayload | null> {
  if (current?.id === id) return current;
  const record = await getUploadedVideo(id);
  if (!record) return null;
  return activateUploadedRecord(record);
}
