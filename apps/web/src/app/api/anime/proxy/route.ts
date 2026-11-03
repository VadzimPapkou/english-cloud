import { NextRequest, NextResponse } from "next/server";
import { requireUser, unauthorized } from "@/lib/auth";
import { fetchProxied, parseProxyToken } from "@/lib/anime/hls-proxy";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Authenticated HLS/media proxy.
 * Tokens are HMAC-signed (url + referer + expiry) so this is not an open relay.
 */
export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (!user) return unauthorized();

  const token = request.nextUrl.searchParams.get("t");
  if (!token) {
    return NextResponse.json({ ok: false, error: "missing token" }, { status: 400 });
  }

  try {
    const { u, r } = parseProxyToken(token);
    const proxied = await fetchProxied({ url: u, referer: r });
    return new NextResponse(new Uint8Array(proxied.body), {
      status: 200,
      headers: {
        "Content-Type": proxied.contentType,
        "Cache-Control": proxied.rewritten
          ? "private, max-age=60"
          : "private, max-age=300",
        "Access-Control-Allow-Origin": request.headers.get("origin") || "*",
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const status =
      /expired|signature|bad proxy/i.test(msg) ? 403 : 502;
    return NextResponse.json({ ok: false, error: msg }, { status });
  }
}
