import { NextResponse } from "next/server";
import { getSession } from "./session";
import { getUser } from "./db/users";
import { listUserPermissions } from "./db/permissions";
import type { PermissionKey } from "./permissions";
import type { UserRow } from "./types";

export type AuthedUser = UserRow & { permissions: string[] };

export async function requireUser(): Promise<UserRow | null> {
  const session = await getSession();
  if (!session.userId) return null;
  return getUser(session.userId);
}

export async function requireUserWithPermissions(): Promise<AuthedUser | null> {
  const user = await requireUser();
  if (!user) return null;
  const permissions = await listUserPermissions(user.id);
  return { ...user, permissions };
}

export async function requirePermission(
  permission: PermissionKey | string,
): Promise<AuthedUser | null> {
  const user = await requireUserWithPermissions();
  if (!user) return null;
  if (!user.permissions.includes(permission)) return null;
  return user;
}

export function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}

export function forbidden() {
  return NextResponse.json({ ok: false, error: "forbidden" }, { status: 403 });
}
