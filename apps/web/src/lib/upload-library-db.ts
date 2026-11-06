/** IndexedDB library for local video uploads. Client-only. */

export type UploadedVideoMeta = {
  id: string;
  title: string;
  videoName: string;
  videoType: string;
  subText: string;
  subName: string;
  createdAt: number;
  bytes: number;
  /** JPEG data-URL from mid-frame; optional for older rows. */
  thumbDataUrl?: string | null;
};

export type UploadedVideoRecord = UploadedVideoMeta & {
  videoBlob: Blob;
};

const DB_NAME = "english-cloud-uploads";
const DB_VERSION = 1;
const META_STORE = "meta";
const BLOB_STORE = "blobs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () =>
      reject(req.error ?? new Error("indexedDB open failed"));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(META_STORE)) {
        const meta = db.createObjectStore(META_STORE, { keyPath: "id" });
        meta.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error("indexedDB request failed"));
  });
}

function waitTx(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("indexedDB tx failed"));
    tx.onabort = () => reject(tx.error ?? new Error("indexedDB tx aborted"));
  });
}

export function newUploadId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `u-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function listUploadedVideos(): Promise<UploadedVideoMeta[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(META_STORE, "readonly");
    const all = await reqToPromise(
      tx.objectStore(META_STORE).getAll() as IDBRequest<UploadedVideoMeta[]>,
    );
    return (all || []).sort((a, b) => b.createdAt - a.createdAt);
  } finally {
    db.close();
  }
}

export async function getUploadedVideo(
  id: string,
): Promise<UploadedVideoRecord | null> {
  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], "readonly");
    const meta = await reqToPromise(
      tx.objectStore(META_STORE).get(id) as IDBRequest<
        UploadedVideoMeta | undefined
      >,
    );
    if (!meta) return null;
    const blobRow = await reqToPromise(
      tx.objectStore(BLOB_STORE).get(id) as IDBRequest<
        { id: string; blob: Blob } | undefined
      >,
    );
    if (!blobRow?.blob) return null;
    return { ...meta, videoBlob: blobRow.blob };
  } finally {
    db.close();
  }
}

export async function saveUploadedVideo(input: {
  id?: string;
  title: string;
  videoFile: File;
  subText: string;
  subName: string;
  thumbDataUrl?: string | null;
}): Promise<UploadedVideoMeta> {
  const id = input.id || newUploadId();
  const meta: UploadedVideoMeta = {
    id,
    title: input.title.trim() || input.videoFile.name,
    videoName: input.videoFile.name,
    videoType: input.videoFile.type || "video/mp4",
    subText: input.subText,
    subName: input.subName,
    createdAt: Date.now(),
    bytes: input.videoFile.size,
    thumbDataUrl: input.thumbDataUrl ?? null,
  };

  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
    tx.objectStore(META_STORE).put(meta);
    tx.objectStore(BLOB_STORE).put({ id, blob: input.videoFile });
    await waitTx(tx);
    return meta;
  } finally {
    db.close();
  }
}

export async function patchUploadedVideoMeta(
  id: string,
  patch: Partial<
    Pick<UploadedVideoMeta, "title" | "thumbDataUrl" | "subText" | "subName">
  >,
): Promise<UploadedVideoMeta | null> {
  const db = await openDb();
  try {
    const tx = db.transaction(META_STORE, "readwrite");
    const store = tx.objectStore(META_STORE);
    const existing = await reqToPromise(
      store.get(id) as IDBRequest<UploadedVideoMeta | undefined>,
    );
    if (!existing) {
      await waitTx(tx);
      return null;
    }
    const next: UploadedVideoMeta = { ...existing, ...patch };
    store.put(next);
    await waitTx(tx);
    return next;
  } finally {
    db.close();
  }
}

export async function deleteUploadedVideo(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction([META_STORE, BLOB_STORE], "readwrite");
    tx.objectStore(META_STORE).delete(id);
    tx.objectStore(BLOB_STORE).delete(id);
    await waitTx(tx);
  } finally {
    db.close();
  }
}

export function formatUploadBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
