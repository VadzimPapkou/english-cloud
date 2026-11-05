import fs from "fs";
import path from "path";
import { projectRoot } from "@/lib/env";

/** Sibling `english` repo next to this monorepo. */
export function englishRepoRoot() {
  return (
    process.env.ENGLISH_REPO_PATH ||
    path.resolve(projectRoot(), "../english")
  );
}

export type DefaultMediaKind = "video" | "subs";

export type DefaultMediaPaths = {
  title: string;
  videoPath: string;
  subsPath: string;
};

export function defaultMediaPaths(): DefaultMediaPaths {
  const root = englishRepoRoot();
  return {
    title: "The Apothecary Diaries · S01E01 (dub)",
    videoPath:
      process.env.DEFAULT_VIDEO_PATH ||
      path.join(
        root,
        "tmp",
        "The Apothecary Diaries Episode 1.dub.mp4",
      ),
    subsPath:
      process.env.DEFAULT_SUBS_PATH ||
      path.join(
        root,
        "apothecary-diaries-s01-en-opensubtitles",
        "S01E01.en.vtt",
      ),
  };
}

export function resolveDefaultMediaFile(kind: DefaultMediaKind): {
  filePath: string;
  contentType: string;
} | null {
  const paths = defaultMediaPaths();
  if (kind === "video") {
    return { filePath: paths.videoPath, contentType: "video/mp4" };
  }
  if (kind === "subs") {
    return { filePath: paths.subsPath, contentType: "text/vtt; charset=utf-8" };
  }
  return null;
}

export function defaultMediaStatus() {
  const paths = defaultMediaPaths();
  const videoExists = fs.existsSync(/* turbopackIgnore: true */ paths.videoPath);
  const subsExist = fs.existsSync(/* turbopackIgnore: true */ paths.subsPath);
  return {
    title: paths.title,
    videoPath: paths.videoPath,
    subsPath: paths.subsPath,
    videoExists,
    subsExist,
    available: videoExists && subsExist,
    videoUrl: "/api/media/file?kind=video",
    subsUrl: "/api/media/file?kind=subs",
  };
}
