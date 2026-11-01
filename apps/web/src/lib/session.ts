import { getIronSession, SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import { sessionSecret } from "./env";

export type SessionData = {
  isLoggedIn?: boolean;
  userId?: number;
  username?: string;
};

export function sessionOptions(): SessionOptions {
  return {
    password: sessionSecret(),
    cookieName: "english_cloud_session",
    cookieOptions: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      sameSite: "lax",
      path: "/",
    },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}
