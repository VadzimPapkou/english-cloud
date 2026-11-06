/** IndexedDB queue for Anki notes when AnkiConnect is offline. Client-only. */

export type AnkiMediaFile = {
  filename: string;
  data: string;
  role: "sound" | "context" | string;
};

export type QueuedAnkiCard = {
  id: string;
  lemma: string;
  createdAt: number;
  deck: string;
  model: string;
  fields: Record<string, string>;
  media: AnkiMediaFile[];
  tags: string[];
};

const DB_NAME = "english-cloud-anki";
const DB_VERSION = 1;
const STORE = "queue";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error ?? new Error("indexedDB open failed"));
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, { keyPath: "id" });
        store.createIndex("lemma", "lemma", { unique: false });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
  });
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("indexedDB request failed"));
  });
}

export function newQueueId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `q-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export async function listQueuedCards(): Promise<QueuedAnkiCard[]> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, "readonly");
    const all = await reqToPromise(
      tx.objectStore(STORE).getAll() as IDBRequest<QueuedAnkiCard[]>,
    );
    return (all || []).sort((a, b) => a.createdAt - b.createdAt);
  } finally {
    db.close();
  }
}

export async function countQueuedCards(): Promise<number> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, "readonly");
    return await reqToPromise(tx.objectStore(STORE).count());
  } finally {
    db.close();
  }
}

export async function enqueueCard(
  card: Omit<QueuedAnkiCard, "id" | "createdAt"> & {
    id?: string;
    createdAt?: number;
  },
): Promise<QueuedAnkiCard> {
  const lemma = card.lemma.trim().toLowerCase();
  const item: QueuedAnkiCard = {
    id: card.id || newQueueId(),
    lemma,
    createdAt: card.createdAt ?? Date.now(),
    deck: card.deck,
    model: card.model,
    fields: card.fields,
    media: card.media,
    tags: card.tags,
  };
  const db = await openDb();
  try {
    // Replace any prior queued note for the same lemma.
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const idx = store.index("lemma");
    const existing = await reqToPromise(
      idx.getAll(lemma) as IDBRequest<QueuedAnkiCard[]>,
    );
    for (const row of existing || []) {
      store.delete(row.id);
    }
    store.put(item);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("enqueue failed"));
    });
    return item;
  } finally {
    db.close();
  }
}

export async function removeQueuedCard(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(id);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("delete failed"));
    });
  } finally {
    db.close();
  }
}

export async function removeQueuedByLemma(lemma: string): Promise<number> {
  const key = lemma.trim().toLowerCase();
  const db = await openDb();
  try {
    const tx = db.transaction(STORE, "readwrite");
    const store = tx.objectStore(STORE);
    const existing = await reqToPromise(
      store.index("lemma").getAll(key) as IDBRequest<QueuedAnkiCard[]>,
    );
    for (const row of existing || []) {
      store.delete(row.id);
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("delete failed"));
    });
    return existing?.length ?? 0;
  } finally {
    db.close();
  }
}
