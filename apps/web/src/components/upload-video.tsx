"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Info, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  activateUploadedRecord,
  clearLocalMedia,
  getLocalMedia,
} from "@/lib/local-media-store";
import {
  deleteUploadedVideo,
  formatUploadBytes,
  getUploadedVideo,
  listUploadedVideos,
  patchUploadedVideoMeta,
  saveUploadedVideo,
  type UploadedVideoMeta,
} from "@/lib/upload-library-db";
import { captureMidframeThumbnail } from "@/lib/video-thumbnail";
import { cn } from "@/lib/utils";

const VIDEO_ACCEPT = "video/*,.mp4,.webm,.mkv,.mov";
const VIDEO_FORMATS = [".mp4", ".webm", ".mkv", ".mov"] as const;
const SUB_ACCEPT = ".vtt,.srt,text/vtt";
const SUB_FORMATS = [".vtt", ".srt"] as const;

function FormatHint({ formats }: { formats: readonly string[] }) {
  return (
    <span className="font-normal text-muted-foreground">
      ({formats.join(", ")})
    </span>
  );
}

function UploadCard({
  item,
  busy,
  onOpen,
  onDelete,
  onThumb,
}: {
  item: UploadedVideoMeta;
  busy: boolean;
  onOpen: () => void;
  onDelete: () => void;
  onThumb: (id: string, thumbDataUrl: string) => void;
}) {
  const t = useTranslations("upload");
  useEffect(() => {
    if (item.thumbDataUrl) return;
    let cancelled = false;
    (async () => {
      try {
        const record = await getUploadedVideo(item.id);
        if (!record || cancelled) return;
        const thumb = await captureMidframeThumbnail(record.videoBlob);
        if (!thumb || cancelled) return;
        await patchUploadedVideoMeta(item.id, { thumbDataUrl: thumb });
        if (!cancelled) onThumb(item.id, thumb);
      } catch {
        /* preview is optional */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item.id, item.thumbDataUrl, onThumb]);

  return (
    <li className="min-w-0">
      <div className="group relative flex flex-col gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={onOpen}
          className={cn(
            "relative aspect-video w-full overflow-hidden rounded-xl bg-secondary text-left outline-none",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            "disabled:opacity-60",
          )}
          aria-label={`${t("open")} ${item.title}`}
        >
          {item.thumbDataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.thumbDataUrl}
              alt=""
              className="size-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <span className="absolute inset-0 bg-muted/40" aria-hidden />
          )}
        </button>

        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          disabled={busy}
          aria-label={`${t("delete")} ${item.title}`}
          className={cn(
            "absolute top-2 right-2 z-10 rounded-full bg-black/65 text-white shadow-sm",
            "hover:bg-black/80 hover:text-white",
            "focus-visible:ring-white/40",
          )}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onDelete();
          }}
        >
          <X className="size-3.5" />
        </Button>

        <button
          type="button"
          disabled={busy}
          onClick={onOpen}
          className="min-w-0 px-0.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <p className="line-clamp-2 text-sm font-medium leading-snug transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
            {item.title}
          </p>
          <p className="mt-0.5 truncate text-[12px] text-muted-foreground">
            {formatUploadBytes(item.bytes)}
            {item.subName ? ` · ${item.subName}` : ""}
          </p>
        </button>
      </div>
    </li>
  );
}

export function UploadVideo() {
  const router = useRouter();
  const t = useTranslations("upload");
  const tCommon = useTranslations("common");
  const [title, setTitle] = useState("S01E01");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [subFile, setSubFile] = useState<File | null>(null);
  const [opening, setOpening] = useState(false);
  const [items, setItems] = useState<UploadedVideoMeta[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const refreshList = useCallback(async () => {
    try {
      const next = await listUploadedVideos();
      setItems(next);
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : t("idbError"),
      );
    } finally {
      setLoadingList(false);
    }
  }, [t]);

  useEffect(() => {
    void refreshList();
  }, [refreshList]);

  const onThumb = useCallback((id: string, thumbDataUrl: string) => {
    setItems((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, thumbDataUrl } : item,
      ),
    );
  }, []);

  async function onUpload(e: FormEvent) {
    e.preventDefault();
    if (!videoFile || !subFile) {
      toast.error(`${t("pickVideo")} / ${t("pickSubs")}`);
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
      const episodeTitle = title.trim() || videoFile.name;
      const thumbDataUrl = await captureMidframeThumbnail(videoFile);
      const saved = await saveUploadedVideo({
        title: episodeTitle,
        videoFile,
        subText: text,
        subName: subFile.name,
        thumbDataUrl,
      });
      const record = await getUploadedVideo(saved.id);
      if (!record) throw new Error("Saved upload could not be reloaded");
      activateUploadedRecord(record);
      await refreshList();
      router.push(`/upload/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
      setOpening(false);
    }
  }

  async function openSaved(id: string) {
    setBusyId(id);
    try {
      const record = await getUploadedVideo(id);
      if (!record) {
        toast.error("Upload not found — it may have been deleted");
        await refreshList();
        return;
      }
      activateUploadedRecord(record);
      router.push(`/upload/${encodeURIComponent(id)}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  async function removeSaved(id: string) {
    setBusyId(id);
    try {
      await deleteUploadedVideo(id);
      if (getLocalMedia()?.id === id) clearLocalMedia();
      setItems((prev) => prev.filter((item) => item.id !== id));
      toast.success(t("delete"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <div className="flex w-full flex-col gap-8">
        <div className="flex max-w-xl flex-col gap-4">
          <div>
            <h1 className="text-xl font-medium tracking-tight">{t("title")}</h1>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {t("subtitle")}
            </p>
          </div>

          <form
            onSubmit={onUpload}
            className="flex flex-col gap-3 rounded-2xl bg-secondary/40 p-4 sm:p-5"
          >
            <div className="flex flex-col gap-1.5 text-sm">
              <Label htmlFor="upload-title">{t("titleLabel")}</Label>
              <Input
                id="upload-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="S01E01"
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="inline-flex items-center gap-1.5">
                <Label htmlFor="upload-video">{t("pickVideo")}</Label>
                <FormatHint formats={VIDEO_FORMATS} />
              </div>
              <Input
                id="upload-video"
                type="file"
                accept={VIDEO_ACCEPT}
                className="cursor-pointer pt-1.5"
                onChange={(e) => setVideoFile(e.target.files?.[0] || null)}
              />
            </div>
            <div className="flex flex-col gap-1.5 text-sm">
              <div className="inline-flex items-center gap-1.5">
                <Label htmlFor="upload-subs">{t("pickSubs")}</Label>
                <FormatHint formats={SUB_FORMATS} />
              </div>
              <Input
                id="upload-subs"
                type="file"
                accept={SUB_ACCEPT}
                className="cursor-pointer pt-1.5"
                onChange={(e) => setSubFile(e.target.files?.[0] || null)}
              />
            </div>
            <Button
              type="submit"
              disabled={opening}
              className="mt-1 h-10 self-start rounded-full px-5"
            >
              {opening ? t("saving") : t("save")}
            </Button>
          </form>
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-medium">{t("saved")}</h2>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger
                  type="button"
                  className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full text-muted-foreground",
                    "outline-none transition-colors hover:text-foreground",
                    "focus-visible:ring-3 focus-visible:ring-ring/50",
                  )}
                  aria-label={t("saved")}
                >
                  <Info className="size-3.5" />
                </TooltipTrigger>
                <TooltipContent side="top">{t("subtitle")}</TooltipContent>
              </Tooltip>
            </TooltipProvider>
          </div>

          {loadingList ? (
            <p className="text-sm text-muted-foreground">{tCommon("loading")}</p>
          ) : items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t("noUploads")}</p>
          ) : (
            <ul className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
              {items.map((item) => (
                <UploadCard
                  key={item.id}
                  item={item}
                  busy={busyId === item.id}
                  onOpen={() => void openSaved(item.id)}
                  onDelete={() => void removeSaved(item.id)}
                  onThumb={onThumb}
                />
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
