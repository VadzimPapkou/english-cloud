import { NextResponse } from "next/server";
import { getSession } from "./session";
import { getUser } from "./db/users";

export async function requireUser() {
  const session = await getSession();
  if (!session.userId) return null;
  return getUser(session.userId);
}

export function unauthorized() {
  return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
}
