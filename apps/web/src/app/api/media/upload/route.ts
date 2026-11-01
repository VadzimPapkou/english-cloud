import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { requireUser, unauthorized } from "@/lib/auth";
import { createMedia } from "@/lib/db/media";
import { uploadDir } from "@/lib/env";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const form = await req.formData();
  const video = form.get("video");
  const subtitle = form.get("subtitle");
  const title = String(form.get("title") || "").trim() || "Untitled";

  if (!(video instanceof File) || !(subtitle instanceof File)) {
    return NextResponse.json(
      { ok: false, error: "video and subtitle files required" },
      { status: 400 },
    );
  }

  const subName = subtitle.name.toLowerCase();
  if (!subName.endsWith(".vtt") && !subName.endsWith(".srt")) {
    return NextResponse.json({ ok: false, error: "subtitle must be .vtt or .srt" }, { status: 400 });
  }

  const base = uploadDir();
  const dir = path.join(base, String(user.id), String(Date.now()));
  await fs.mkdir(dir, { recursive: true });

  const videoPath = path.join(dir, video.name.replace(/[^\w.\-]+/g, "_") || "video.mp4");
  const subPath = path.join(dir, subtitle.name.replace(/[^\w.\-]+/g, "_") || "subs.vtt");

  await fs.writeFile(videoPath, Buffer.from(await video.arrayBuffer()));
  await fs.writeFile(subPath, Buffer.from(await subtitle.arrayBuffer()));

  const row = await createMedia({
    userId: user.id,
    title,
    videoPath,
    subtitlePath: subPath,
  });

  return NextResponse.json({ ok: true, id: row.id, title: row.title });
}
