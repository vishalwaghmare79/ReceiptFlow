export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

type Method = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export const api = async <T>(method: Method, path: string, body?: unknown): Promise<T> => {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      // The browser sets the right type for a file upload by itself.
      headers:
        body === undefined || body instanceof FormData ? undefined : { "Content-Type": "application/json" },
      body: body === undefined || body instanceof FormData ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "Could not reach ReceiptFlow. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;

  const data = await response.json().catch(() => null);
  if (response.ok && data) return data as T;
  const error = data?.error;
  throw new ApiError(
    response.status,
    error?.code ?? "SERVER_ERROR",
    error?.message ?? "Something went wrong. Please try again.",
    error?.fields,
  );
};
