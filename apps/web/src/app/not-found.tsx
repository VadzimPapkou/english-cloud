import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-full max-w-lg flex-col items-start justify-center gap-3 px-6 py-16">
      <h1 className="text-2xl font-medium tracking-tight">Page not found</h1>
      <p className="text-muted-foreground text-sm">
        The page you requested does not exist.
      </p>
      <Link href="/videos" className="text-sm underline underline-offset-4">
        Back to videos
      </Link>
    </main>
  );
}
