import path from "path";

export function requireEnv(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}

export function databaseUrl() {
  return requireEnv(
    "DATABASE_URL",
    "postgres://english:english@127.0.0.1:5432/english",
  );
}

export function sessionSecret() {
  return requireEnv("SESSION_SECRET", "dev-session-secret-change-me-32chars");
}

export function ankiConnectUrl() {
  return requireEnv("ANKI_CONNECT_URL", "http://127.0.0.1:8765");
}

export function ankiSyncPublicUrl() {
  return (
    process.env.NEXT_PUBLIC_ANKI_SYNC_PUBLIC_URL ||
    process.env.ANKI_SYNC_PUBLIC_URL ||
    "http://localhost:8080/"
  );
}

export function uploadDir() {
  return requireEnv("UPLOAD_DIR", "./data/uploads");
}

export function projectRoot() {
  return process.env.PROJECT_ROOT || path.resolve(process.cwd(), "../..");
}

export function ankiScriptsDir() {
  return path.join(projectRoot(), "scripts/anki");
}

export function ankiDeck() {
  return process.env.ANKI_DECK || "English::Cloud";
}
