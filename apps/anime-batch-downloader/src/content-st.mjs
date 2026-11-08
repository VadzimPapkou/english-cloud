import fs from "fs";
import {
  CONTENT_ST_API_BASE,
  requireContentStKey,
} from "./config.mjs";

function apiKey() {
  return requireContentStKey();
}

async function api(method, pathOrUrl, { query, body, headers, rawBody } = {}) {
  const base = pathOrUrl.startsWith("http")
    ? pathOrUrl
    : `${CONTENT_ST_API_BASE}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
  const url = new URL(base);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v == null || v === "") continue;
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url, {
    method,
    headers: {
      "X-Api-Key": apiKey(),
      Accept: "application/json",
      ...headers,
    },
    body: rawBody ?? (body != null ? JSON.stringify(body) : undefined),
    signal: AbortSignal.timeout(120_000),
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* non-json */
  }
  if (!res.ok) {
    throw new Error(
      `content.st ${method} ${url.pathname} HTTP ${res.status}: ${text.slice(0, 300)}`,
    );
  }
  if (json && typeof json.status === "number" && json.status >= 400) {
    throw new Error(
      `content.st ${method} ${url.pathname}: ${json.msg || JSON.stringify(json)}`,
    );
  }
  return json ?? { raw: text };
}

export async function accountInfo() {
  const json = await api("GET", "/account/info");
  return json.result;
}

export async function getUploadServer() {
  const json = await api("GET", "/upload/server");
  return json.result;
}

async function sleep(ms) {
  await new Promise((r) => setTimeout(r, ms));
}

/**
 * Chunked upload of a local video file.
 * Returns { file_code, upload_id }.
 */
export async function uploadFile(filePath, { title, fldId } = {}) {
  const stat = fs.statSync(filePath);
  const filename = filePath.split(/[\\/]/).pop();
  const server = await getUploadServer();
  const chunkBytes = Number(server.chunk_bytes) || 83886080;

  const init = await api("GET", server.init_url || "/upload/init", {
    query: {
      filename,
      fileSize: stat.size,
      title: title || filename,
      ...(fldId != null ? { fld_id: fldId } : {}),
    },
  });
  const uploadId = init.result?.upload_id || init.result?.uploadId;
  if (!uploadId) {
    throw new Error(`upload/init missing upload_id: ${JSON.stringify(init)}`);
  }
  const totalChunks =
    Number(init.result?.total_chunks) ||
    Math.ceil(stat.size / chunkBytes);
  const declaredChunk =
    Number(init.result?.chunk_bytes) || chunkBytes;

  const fd = fs.openSync(filePath, "r");
  try {
    for (let index = 0; index < totalChunks; index++) {
      const start = index * declaredChunk;
      const size = Math.min(declaredChunk, stat.size - start);
      const buf = Buffer.alloc(size);
      fs.readSync(fd, buf, 0, size, start);
      // API: body must be exactly chunk_bytes except last chunk = remainder
      await api("POST", server.chunk_url || "/upload/chunk", {
        query: { uploadId, index },
        headers: { "Content-Type": "application/octet-stream" },
        rawBody: buf,
      });
      const pct = (((index + 1) / totalChunks) * 100).toFixed(1);
      process.stdout.write(`\r  upload chunk ${index + 1}/${totalChunks} (${pct}%)`);
    }
  } finally {
    fs.closeSync(fd);
  }
  process.stdout.write("\n");

  await api("GET", server.finish_url || "/upload/finish", {
    query: { uploadId },
  });

  for (let i = 0; i < 120; i++) {
    const st = await api("GET", server.status_url || "/upload/status", {
      query: { uploadId },
    });
    const state = st.result?.state || st.result?.status;
    const fileCode = st.result?.file_code || st.result?.fileCode;
    if (state === "complete" && fileCode) {
      return { file_code: fileCode, upload_id: uploadId };
    }
    if (state === "failed" || state === "error") {
      throw new Error(`upload failed: ${JSON.stringify(st.result)}`);
    }
    await sleep(2000);
  }
  throw new Error(`upload status timeout for ${uploadId}`);
}

export async function addSubtitle(fileCode, { content, lang = "en", label = "English", isDefault = true }) {
  const body = Buffer.from(content, "utf8");
  if (body.length > 512 * 1024) {
    throw new Error(`subtitle too large: ${body.length} bytes (max 512KB)`);
  }
  const json = await api("POST", "/subtitle/add", {
    query: {
      file_code: fileCode,
      lang,
      label,
      default: isDefault ? 1 : 0,
    },
    headers: { "Content-Type": "text/vtt; charset=utf-8" },
    rawBody: body,
  });
  return json.result ?? json;
}

export async function waitFileReady(fileCode, { timeoutMs = 30 * 60_000 } = {}) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const json = await api("GET", "/file/status", { query: { file_code: fileCode } });
    const status = json.result?.status || json.result?.state;
    if (status === "ready") return json.result;
    if (status === "failed") {
      throw new Error(`file ${fileCode} failed: ${JSON.stringify(json.result)}`);
    }
    await sleep(5000);
  }
  throw new Error(`file ${fileCode} not ready after ${timeoutMs}ms`);
}

export async function fileInfo(fileCode) {
  const json = await api("GET", "/file/info", { query: { file_code: fileCode } });
  return json.result;
}

export async function ensureFolder(name, { parentId } = {}) {
  const list = await api("GET", "/folder/list", {
    query: parentId != null ? { fld_id: parentId } : {},
  });
  const folders = list.result?.folders || list.result || [];
  const existing = (Array.isArray(folders) ? folders : []).find(
    (f) => String(f.name || f.fld_name || "").toLowerCase() === name.toLowerCase(),
  );
  if (existing) return existing.fld_id || existing.id;

  const created = await api("GET", "/folder/create", {
    query: { name, ...(parentId != null ? { fld_id: parentId } : {}) },
  });
  return created.result?.fld_id || created.result?.id;
}
