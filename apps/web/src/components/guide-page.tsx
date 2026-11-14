import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

type GuideShot = {
  src: string;
  altKey: "shotAnki" | "shotCatalog" | "shotPlayer" | "shotProfile";
  width: number;
  height: number;
};

const SHOTS = {
  anki: {
    src: "/guide/anki.jpg",
    altKey: "shotAnki",
    width: 1452,
    height: 1594,
  },
  catalog: {
    src: "/guide/catalog.jpg",
    altKey: "shotCatalog",
    width: 1452,
    height: 1594,
  },
  player: {
    src: "/guide/player.jpg",
    altKey: "shotPlayer",
    width: 1452,
    height: 1594,
  },
  profile: {
    src: "/guide/profile.jpg",
    altKey: "shotProfile",
    width: 1452,
    height: 1594,
  },
} as const satisfies Record<string, GuideShot>;

function Shot({
  shot,
  alt,
  priority = false,
}: {
  shot: GuideShot;
  alt: string;
  priority?: boolean;
}) {
  return (
    <figure className="overflow-hidden rounded-xl border border-border/60 bg-secondary/40">
      <Image
        src={shot.src}
        alt={alt}
        width={shot.width}
        height={shot.height}
        className="h-auto w-full"
        sizes="(max-width: 768px) 100vw, 720px"
        priority={priority}
      />
    </figure>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex min-w-[1.5rem] items-center justify-center rounded-md border border-border bg-background px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground shadow-[0_1px_0_var(--border)]">
      {children}
    </kbd>
  );
}

export async function GuidePage() {
  const t = await getTranslations("guide");

  const steps = [
    {
      id: "anki",
      title: t("ankiTitle"),
      body: t("ankiBody"),
      shot: SHOTS.anki,
      links: [{ href: "/anki", label: t("openAnki") }],
    },
    {
      id: "watch",
      title: t("watchTitle"),
      body: t("watchBody"),
      shot: SHOTS.catalog,
      links: [
        { href: "/anime", label: t("openAnime") },
        { href: "/upload", label: t("openUpload") },
      ],
    },
    {
      id: "words",
      title: t("wordsTitle"),
      body: t("wordsBody"),
      shot: SHOTS.player,
      links: null,
    },
  ] as const;

  const keys = [
    { keys: "H", action: t("keyH") },
    { keys: "K", action: t("keyK") },
    { keys: "I", action: t("keyI") },
    { keys: "L", action: t("keyL") },
    { keys: "T", action: t("keyT") },
    { keys: "C", action: t("keyC") },
    { keys: "A / S / D", action: t("keyAsd") },
  ] as const;

  return (
    <article className="mx-auto flex w-full max-w-3xl flex-col gap-10 pb-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="max-w-prose text-sm text-muted-foreground">{t("intro")}</p>
      </header>

      <ol className="flex flex-col gap-12">
        {steps.map((step, index) => (
          <li key={step.id} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <p className="text-xs font-medium text-muted-foreground">
                {t("step", { n: index + 1 })}
              </p>
              <h2 className="text-lg font-semibold tracking-tight">
                {step.title}
              </h2>
              <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
                {step.body}
              </p>
              {step.links ? (
                <p className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-sm">
                  {step.links.map((link) => (
                    <Link
                      key={link.href}
                      href={link.href}
                      className="font-medium text-[#065fd4] underline-offset-2 hover:underline"
                    >
                      {link.label}
                    </Link>
                  ))}
                </p>
              ) : null}
            </div>
            <Shot
              shot={step.shot}
              alt={t(step.shot.altKey)}
              priority={index === 0}
            />
          </li>
        ))}
      </ol>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("keysTitle")}
          </h2>
          <p className="max-w-prose text-sm text-muted-foreground">
            {t("keysBody")}
          </p>
        </div>
        <ul className="divide-y divide-border/70 rounded-xl border border-border/60">
          {keys.map((row) => (
            <li
              key={row.keys}
              className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm"
            >
              <span className="text-muted-foreground">{row.action}</span>
              <span className="shrink-0">
                {row.keys.includes("/") ? (
                  <span className="inline-flex items-center gap-1">
                    {row.keys.split(" / ").map((k) => (
                      <Kbd key={k}>{k}</Kbd>
                    ))}
                  </span>
                ) : (
                  <Kbd>{row.keys}</Kbd>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <h2 className="text-lg font-semibold tracking-tight">
            {t("queueTitle")}
          </h2>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {t("queueBody")}
          </p>
          <p className="pt-1 text-sm">
            <Link
              href="/profile"
              className="font-medium text-[#065fd4] underline-offset-2 hover:underline"
            >
              {t("openProfile")}
            </Link>
          </p>
        </div>
        <Shot shot={SHOTS.profile} alt={t("shotProfile")} />
      </section>
    </article>
  );
}
