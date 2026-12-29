import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { SessionData } from "@/types/models";

const SESSION_COOKIE_NAME = "mxpos_session";
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days

function getSecretKey(): Uint8Array {
  const secret = process.env.SESSION_SECRET;
  if (!secret) {
    throw new Error("SESSION_SECRET environment variable is not set");
  }
  return new TextEncoder().encode(secret);
}

export async function createSessionToken(data: SessionData): Promise<string> {
  return new SignJWT({ ...data })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string): Promise<SessionData | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    return payload as unknown as SessionData;
  } catch {
    return null;
  }
}

export async function setSessionCookie(sessionData: SessionData): Promise<void> {
  const token = await createSessionToken(sessionData);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: SESSION_MAX_AGE_SECONDS,
    path: "/",
  });
}

export async function getSession(): Promise<SessionData | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  const session = await verifySessionToken(token);
  if (session?.role === "DISTRIBUTOR") return withFreshStores(session);
  return session;
}

// The login cookie keeps the distributor's stores from the moment they logged in.
// A store linked to them later (Admin / ASM / C&F added it with their number) would
// stay invisible until they log out and in again, so read the links fresh each time.
export async function withFreshStores(session: SessionData): Promise<SessionData> {
  try {
    const { adminDb } = await import("@/lib/db/admin");
    const links = ((await adminDb.ref(`userStoreMemberships/${session.uid}`).get()).val() as Record<string, unknown> | null) ?? {};
    const ids = Object.keys(links);
    return { ...session, storeIds: ids, distributorIds: ids };
  } catch {
    return session;
  }
}

export async function clearSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 0,
    path: "/",
  });
}

export async function requireSession(): Promise<SessionData> {
  const session = await getSession();
  if (!session) {
    throw new Error("UNAUTHORIZED");
  }
  return session;
}
