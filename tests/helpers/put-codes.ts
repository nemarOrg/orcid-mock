// What a mock answers once a baseline has used up put-codes to `largest`: three creates that each
// need a new one, then the health check. For the server and the self-hosted Worker alike.
import { expect } from "bun:test";

/** Sends an admin request; it must reject, not wait, when the mock stops answering. */
export type SendAdmin = (
  method: string,
  path: string,
  body?: unknown,
) => Promise<{ status: number; json: unknown }>;

/**
 * Uploads a baseline whose largest put-code is `largest` and returns the answer's status and the
 * put-codes of three users created after it, having checked that each create is a 201 with a
 * put-code of its own that is a safe integer, and that the mock still answers its health check.
 */
export async function createAfterPutCode(
  send: SendAdmin,
  largest: number,
): Promise<{ upload: number; created: number[] }> {
  const user = (given_names: string, put_code?: number) => ({
    name: { given_names, visibility: "public" },
    keywords: [{ put_code, content: "k", visibility: "public" }],
  });
  const upload = await send("PUT", "/__admin/baseline", {
    clients: [],
    users: [user("Largest", largest)],
  });
  const created: number[] = [];
  for (const name of ["One", "Two", "Three"]) {
    const answer = await send("POST", "/__admin/users", user(name));
    expect(answer.status).toBe(201);
    const [keyword] = (answer.json as { keywords: Array<{ put_code: number }> }).keywords;
    created.push(keyword?.put_code as number);
  }
  expect(created.every(Number.isSafeInteger)).toBe(true);
  expect(new Set(created).size).toBe(created.length);
  expect((await send("GET", "/__admin/health")).status).toBe(200);
  return { upload: upload.status, created };
}
