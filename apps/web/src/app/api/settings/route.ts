import { NextResponse } from "next/server";
import {
  requireUser,
  requireUserWithPermissions,
  unauthorized,
} from "@/lib/auth";
import { isCefrLevel, type CefrLevel } from "@/lib/cefr";
import { updateUserBaseLevel } from "@/lib/db/user-settings";
import { updateUserFdIgnoredTags } from "@/lib/db/users";
import {
  DEFAULT_FD_IGNORED_TAGS,
  FD_IGNORABLE_TAGS,
  normalizeFdIgnoredTags,
} from "@/lib/fd-ignored-tags";
import { listUserPermissions } from "@/lib/db/permissions";

export const runtime = "nodejs";

export async function GET() {
  const user = await requireUserWithPermissions();
  if (!user) return unauthorized();
  return NextResponse.json({
    ok: true,
    baseLevel: user.base_level,
    fdIgnoredTags: user.fd_ignored_tags,
    fdIgnorableTags: [...FD_IGNORABLE_TAGS],
    fdIgnoredTagsDefault: [...DEFAULT_FD_IGNORED_TAGS],
    user: {
      id: user.id,
      username: user.username,
      base_level: user.base_level,
      fd_ignored_tags: user.fd_ignored_tags,
      permissions: user.permissions,
    },
  });
}

export async function PATCH(request: Request) {
  const user = await requireUser();
  if (!user) return unauthorized();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid json" }, { status: 400 });
  }
  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "invalid body" }, { status: 400 });
  }

  const patch = body as {
    baseLevel?: unknown;
    base_level?: unknown;
    fdIgnoredTags?: unknown;
    fd_ignored_tags?: unknown;
  };

  const hasLevel = "baseLevel" in patch || "base_level" in patch;
  const hasTags = "fdIgnoredTags" in patch || "fd_ignored_tags" in patch;
  if (!hasLevel && !hasTags) {
    return NextResponse.json(
      { ok: false, error: "baseLevel or fdIgnoredTags required" },
      { status: 400 },
    );
  }

  try {
    let updated = user;

    if (hasLevel) {
      const raw = patch.baseLevel ?? patch.base_level;
      if (typeof raw !== "string" || !isCefrLevel(raw)) {
        return NextResponse.json(
          { ok: false, error: "baseLevel must be A1–C2" },
          { status: 400 },
        );
      }
      const next = await updateUserBaseLevel(user.id, raw as CefrLevel);
      if (!next) {
        return NextResponse.json(
          { ok: false, error: "user not found" },
          { status: 404 },
        );
      }
      updated = next;
    }

    if (hasTags) {
      const raw = patch.fdIgnoredTags ?? patch.fd_ignored_tags;
      if (!Array.isArray(raw) || raw.some((t) => typeof t !== "string")) {
        return NextResponse.json(
          { ok: false, error: "fdIgnoredTags must be a string array" },
          { status: 400 },
        );
      }
      const next = await updateUserFdIgnoredTags(
        user.id,
        normalizeFdIgnoredTags(raw),
      );
      if (!next) {
        return NextResponse.json(
          { ok: false, error: "user not found" },
          { status: 404 },
        );
      }
      updated = next;
    }

    const permissions = await listUserPermissions(updated.id);
    return NextResponse.json({
      ok: true,
      baseLevel: updated.base_level,
      fdIgnoredTags: updated.fd_ignored_tags,
      fdIgnorableTags: [...FD_IGNORABLE_TAGS],
      fdIgnoredTagsDefault: [...DEFAULT_FD_IGNORED_TAGS],
      user: { ...updated, permissions },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
