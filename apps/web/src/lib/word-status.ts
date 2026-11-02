import type { UserWordStatus } from "./types";

export function statusDisplayLabel(
  status: UserWordStatus | null | undefined,
  hasAnkiCard?: boolean,
): string | null {
  if (status === "known") return "Known";
  if (status === "ignored") return "Ignored";
  if (status === "learning") {
    return hasAnkiCard ? "Learning · Anki" : "Learning";
  }
  return null;
}

export function statusBadgeClass(
  status: UserWordStatus | null | undefined,
): string {
  if (status === "known") return "status-badge status-known";
  if (status === "ignored") return "status-badge status-ignored";
  if (status === "learning") return "status-badge status-learning";
  return "status-badge status-unknown";
}
