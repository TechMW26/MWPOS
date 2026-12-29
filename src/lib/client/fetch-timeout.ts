// fetch that gives up after a while, so a Save button never spins forever.
export const SLOW_SERVER_MESSAGE = "The server is taking too long. Refresh the list to see if it saved before trying again.";

export async function fetchWithTimeout(url: string, init: RequestInit = {}, ms = 45000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw new Error(SLOW_SERVER_MESSAGE);
    throw new Error("Network problem. Check the internet and try again.");
  } finally {
    clearTimeout(timer);
  }
}

// Read a JSON body, or say plainly what the server sent back.
export async function jsonOrError<T = any>(response: Response, fallback: string): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 504 || response.status === 502) throw new Error(SLOW_SERVER_MESSAGE);
    throw new Error(data?.message || fallback);
  }
  return data as T;
}
