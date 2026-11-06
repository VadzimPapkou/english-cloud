"use client";

import { FormEvent, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { setLocalMedia, slugifyTitle } from "@/lib/local-media-store";

export function UploadVideo() {
  const router = useRouter();
  const [title, setTitle] = useState("S01E01");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [opening, setOpening] = useState(false);

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    if (!videoFile || !subFile) {
      toast.error("Choose both a video file and a subtitle (.vtt/.srt)");
      return;
    }
    const subName = subFile.name.toLowerCase();
    if (!subName.endsWith(".vtt") && !subName.endsWith(".srt")) {
      toast.error("subtitle must be .vtt or .srt");
      return;
    }

    setOpening(true);
    try {
      const text = await subFile.text();
      const url = URL.createObjectURL(videoFile);
      const episodeTitle = title.trim() || videoFile.name;
      setLocalMedia({
        videoUrl: url,
        subText: text,
        subName: subFile.name,
        title: episodeTitle,
      });
      router.push(
        `/videos/upload/${encodeURIComponent(slugifyTitle(episodeTitle))}`,
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setOpening(false);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <Breadcrumbs
        items={[
          { label: "Videos", href: "/videos" },
          { label: "Upload" },
        ]}
      />

      <div className="mx-auto flex w-full max-w-md flex-col gap-4">
        <div>
          <h1 className="text-xl font-medium tracking-tight">Upload</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Open a local video with subtitles in the browser.
          </p>
        </div>

        <form
          onSubmit={onUpload}
          className="flex flex-col gap-3 rounded-2xl bg-secondary/40 p-4 sm:p-5"
        >
          <div className="flex flex-col gap-1.5 text-sm">
            <Label htmlFor="upload-title">Title</Label>
            <Input
              id="upload-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="S01E01"
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <Label htmlFor="upload-video">Video</Label>
            <Input
              id="upload-video"
              type="file"
              accept="video/*,.mp4,.webm,.mkv,.mov"
              className="cursor-pointer pt-1.5"
              onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <Label htmlFor="upload-subs">Subtitles</Label>
            <Input
              id="upload-subs"
              type="file"
              accept=".vtt,.srt,text/vtt"
              className="cursor-pointer pt-1.5"
              onChange={(e) => setSubFile(e.target.files?.[0] || null)}
            />
          </div>
          <Button
            type="submit"
            disabled={opening}
            className="mt-1 h-10 self-start rounded-full px-5"
          >
            {opening ? "Opening…" : "Open"}
          </Button>
        </form>
      </div>
    </section>
  );
}
