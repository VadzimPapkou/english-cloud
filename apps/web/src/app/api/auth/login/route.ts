import { NextResponse } from "next/server";
import { verifyLogin } from "@/lib/db/users";
import { getSession } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const username = String(body.username || "").trim();
  const password = String(body.password || "");
  if (!username || !password) {
    return NextResponse.json(
      { ok: false, error: "username and password required" },
      { status: 400 },
    );
  }
  const user = await verifyLogin(username, password);
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "invalid credentials" },
      { status: 401 },
    );
  }
  const session = await getSession();
  session.isLoggedIn = true;
  session.userId = user.id;
  session.username = user.username;
  await session.save();
  return NextResponse.json({ ok: true, user });
}
