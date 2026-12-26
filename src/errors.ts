/** Error body in the shape OpenAI SDKs understand. */
export function apiError(status: number, message: string, type = "invalid_request_error", headers?: HeadersInit) {
  return Response.json({ error: { message, type } }, { status, headers });
}

export class BadRequest extends Error {}
