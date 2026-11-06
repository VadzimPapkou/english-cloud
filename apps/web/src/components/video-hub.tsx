import Link from "next/link";
import { HardDriveUpload, TvMinimalPlay, type LucideIcon } from "lucide-react";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { cn } from "@/lib/utils";

const CARDS: {
  href: string;
  title: string;
  description: string;
  Icon: LucideIcon;
}[] = [
  {
    href: "/videos/anime",
    title: "Anime",
    description: "Browse AniList and open an episode.",
    Icon: TvMinimalPlay,
  },
  {
    href: "/videos/upload",
    title: "Upload",
    description: "Play a file from your computer.",
    Icon: HardDriveUpload,
  },
];

export function VideoHub() {
  return (
    <section className="flex flex-col gap-5">
      <Breadcrumbs items={[{ label: "Videos" }]} />

      <div className="flex flex-wrap gap-3">
        {CARDS.map(({ href, title, description, Icon }) => (
          <Link
            key={href}
            href={href}
            className={cn(
              "group flex w-full max-w-[17.5rem] items-start gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-3",
              "outline-none transition-[border-color,background-color] duration-200",
              "hover:border-[#3ea6ff]/55 hover:bg-secondary/40",
              "focus-visible:ring-2 focus-visible:ring-[#3ea6ff] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
            )}
          >
            <span
              className={cn(
                "flex size-9 shrink-0 items-center justify-center rounded-lg",
                "bg-secondary text-foreground",
                "transition-colors duration-200",
                "group-hover:bg-[#3ea6ff]/15 group-hover:text-[#065fd4]",
                "dark:group-hover:text-[#3ea6ff]",
              )}
              aria-hidden
            >
              <Icon className="size-[18px]" strokeWidth={1.75} />
            </span>
            <div className="min-w-0 pt-px">
              <h2 className="text-sm font-medium tracking-tight text-foreground transition-colors duration-200 group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
                {title}
              </h2>
              <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">
                {description}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
