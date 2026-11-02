import Link from "next/link";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { cn } from "@/lib/utils";

function AnimePoster({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "video-hub-poster relative isolate overflow-hidden bg-[#12141c]",
        className,
      )}
      aria-hidden
    >
      <div className="absolute inset-0 bg-[radial-gradient(120%_80%_at_12%_8%,rgba(6,95,212,0.38),transparent_55%),radial-gradient(90%_70%_at_92%_88%,rgba(255,0,0,0.2),transparent_52%)]" />
      <div className="absolute inset-x-0 top-[18%] flex items-end justify-center gap-3 px-6">
        <span className="h-[42%] w-[22%] rounded-md bg-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.45)] ring-1 ring-white/10 backdrop-blur-[1px] transition-transform duration-500 ease-out group-hover:-translate-y-1 group-hover:rotate-[-4deg]" />
        <span className="h-[58%] w-[28%] rounded-md bg-white/15 shadow-[0_16px_48px_rgba(0,0,0,0.5)] ring-1 ring-white/15 transition-transform duration-500 ease-out group-hover:-translate-y-2" />
        <span className="h-[46%] w-[22%] rounded-md bg-white/10 shadow-[0_12px_40px_rgba(0,0,0,0.45)] ring-1 ring-white/10 transition-transform duration-500 ease-out group-hover:-translate-y-1 group-hover:rotate-[5deg]" />
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/70 to-transparent" />
      <div className="absolute bottom-4 left-4 flex size-11 items-center justify-center rounded-full bg-[#ff0000] text-white shadow-[0_8px_24px_rgba(255,0,0,0.35)] transition-transform duration-300 ease-out group-hover:scale-105">
        <svg viewBox="0 0 24 24" className="size-5 translate-x-px fill-current">
          <path d="M8 5.14v13.72L19 12 8 5.14z" />
        </svg>
      </div>
      <div className="video-hub-scan absolute inset-0 opacity-[0.12]" />
    </div>
  );
}

function UploadPoster({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "video-hub-poster relative isolate overflow-hidden bg-[#171717]",
        className,
      )}
      aria-hidden
    >
      <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_30%,rgba(255,255,255,0.08),transparent_60%)]" />
      <div className="video-hub-sprocket absolute inset-y-0 left-0 w-4" />
      <div className="video-hub-sprocket absolute inset-y-0 right-0 w-4" />
      <div className="absolute inset-[18%_22%] rounded-xl border border-dashed border-white/25 bg-white/[0.04] transition-[border-color,background-color] duration-300 group-hover:border-white/40 group-hover:bg-white/[0.07]" />
      <div className="absolute left-1/2 top-[42%] flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-white/10 ring-1 ring-white/15 transition-transform duration-300 ease-out group-hover:-translate-y-1">
          <svg
            viewBox="0 0 24 24"
            className="size-6 stroke-white/90"
            fill="none"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 16V5" />
            <path d="m8 9 4-4 4 4" />
            <path d="M5 19h14" />
          </svg>
        </span>
      </div>
      <div className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/55 to-transparent" />
    </div>
  );
}

const CARDS = [
  {
    href: "/videos/anime",
    title: "Anime",
    description: "Find a show and open an episode.",
    Poster: AnimePoster,
  },
  {
    href: "/videos/upload",
    title: "Upload",
    description: "Play a file from your computer.",
    Poster: UploadPoster,
  },
] as const;

export function VideoHub() {
  return (
    <section className="flex flex-col gap-5">
      <Breadcrumbs items={[{ label: "Videos" }]} />

      <div className="grid gap-5 sm:grid-cols-2 sm:gap-6">
        {CARDS.map(({ href, title, description, Poster }) => (
          <Link
            key={href}
            href={href}
            className="video-hub-card group block min-w-0 rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-[#3ea6ff] focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            <Poster className="aspect-video w-full rounded-2xl" />
            <div className="mt-3 px-0.5">
              <h2 className="text-lg font-medium tracking-tight text-foreground transition-colors group-hover:text-[#065fd4] dark:group-hover:text-[#3ea6ff]">
                {title}
              </h2>
              <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
                {description}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
