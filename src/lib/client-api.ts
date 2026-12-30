export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

let csrfPromise: Promise<string> | null = null;

async function getCsrfToken(): Promise<string> {
  const response = await fetch("/api/auth/csrf", { cache: "no-store" });
  if (!response.ok) throw new ApiRequestError(response.status, "CSRF_UNAVAILABLE", "Unable to start this change.");
  const data = (await response.json()) as { csrfToken?: unknown };
  if (typeof data.csrfToken !== "string" || !data.csrfToken) {
    throw new ApiRequestError(500, "CSRF_UNAVAILABLE", "Unable to start this change.");
  }
  return data.csrfToken;
}

async function csrfToken(): Promise<string> {
  if (!csrfPromise) {
    csrfPromise = getCsrfToken().catch((error) => {
      csrfPromise = null;
      throw error;
    });
  }
  return csrfPromise;
}

function requestError(response: Response, payload: unknown): ApiRequestError {
  const error = (payload as { error?: Record<string, unknown> } | null)?.error;
  const code = typeof error?.code === "string" ? error.code : "REQUEST_FAILED";
  const message =
    typeof error?.message === "string"
      ? error.message
      : "The request could not be completed.";
  return new ApiRequestError(response.status, code, message, error);
}

async function readPayload(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

export async function readJson<T = unknown>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store" });
  } catch {
    throw new ApiRequestError(0, "NETWORK_ERROR", "The workspace could not be reached. Try again.");
  }
  const payload = await readPayload(response);
  if (!response.ok) throw requestError(response, payload);
  return payload as T;
}

export async function mutateJson<T = unknown>(
  url: string,
  method: "POST" | "PUT" | "PATCH" | "DELETE",
  body?: unknown,
): Promise<T> {
  const token = await csrfToken();
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-CSRF-Token": token,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new ApiRequestError(0, "NETWORK_ERROR", "The workspace could not be reached. Try again.");
  }

  const payload = await readPayload(response);
  if (!response.ok) {
    if (response.status === 403) csrfPromise = null;
    throw requestError(response, payload);
  }
  return payload as T;
}
