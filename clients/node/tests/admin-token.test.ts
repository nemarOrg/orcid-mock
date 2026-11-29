// The admin token: a mock started with `ADMIN_TOKEN` and the helpers that send it. The mock is
// this repository's server, started with the token; the container case is in container.test.ts.
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { OrcidMockClient, OrcidMockError, type OrcidMockUser } from "../src/client";
import { resolveAdminToken } from "../src/shared";
import { OrcidMockStartError, startOrConnect } from "../src/start";
import { OrcidMockContainer } from "../src/testcontainers";
import { newAdminToken, type RepoServer, startRepoServer, withEnv } from "./support";

setDefaultTimeout(60_000);

const token = newAdminToken();
let server: RepoServer;

beforeAll(async () => {
  server = await startRepoServer({ adminToken: token });
}, 30_000);

afterAll(async () => {
  await server?.stop();
});

const newUser = (given: string, email: string): OrcidMockUser => ({
  name: { given_names: given, family_name: "Tester", visibility: "public" },
  emails: [{ email, primary: true, verified: true, visibility: "public" }],
});

/** Each admin call the client has, and the headless sign-in, against a token-guarded mock. */
async function everyAction(client: OrcidMockClient): Promise<void> {
  expect((await client.reset()).status).toBe("ok");
  expect(await client.health()).toEqual({ status: "ok", users: 3, clients: 2 });
  const [first] = await client.users();
  if (!first?.orcid) throw new Error("the starter has users");
  expect(await client.user(first.orcid)).toEqual(first);
  const created = await client.createUser(newUser("Token", "token@example.test"));
  if (!created.orcid) throw new Error("a created user has an iD");
  const replaced = await client.putUser(created.orcid, newUser("Replaced", "token@example.test"));
  expect(replaced.name.given_names).toBe("Replaced");
  await client.deleteUser(created.orcid);
  await client.putClient("APP-TOKEN", {
    client_secret: "s",
    redirect_uris: ["http://localhost:4000/cb"],
  });
  expect(await client.advanceClock(1)).toBe(1_000);
  expect((await client.signIn({ orcid: first.orcid })).orcid).toBe(first.orcid);
  expect(await client.reset()).toEqual({ status: "ok", users: 3, clients: 2 });
}

/** The error a call throws, or a failure when it does not throw one. */
async function refusal(call: () => Promise<unknown>): Promise<OrcidMockError> {
  const error = await call().then(
    () => null,
    (thrown: unknown) => thrown,
  );
  if (!(error instanceof OrcidMockError)) throw new Error(`expected an OrcidMockError: ${error}`);
  return error;
}

describe("a mock that requires an admin token", () => {
  test("every action works with the token as an option", async () => {
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, () =>
      everyAction(new OrcidMockClient(server.url, { adminToken: token })),
    );
  });

  test("every action works with the token from ORCID_MOCK_ADMIN_TOKEN", async () => {
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", token, () =>
      everyAction(new OrcidMockClient(server.url)),
    );
  });

  test("startOrConnect passes the token to the client it connects with", async () => {
    const mock = await withEnv("ORCID_MOCK_URL", server.url, () =>
      startOrConnect({ adminToken: token }),
    );
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, () => everyAction(mock.client));
  });

  test("without the token an admin call throws, naming the variable", async () => {
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, async () => {
      const client = new OrcidMockClient(server.url);
      // Health is exempt from the token, so a helper can still tell the mock is up.
      expect((await client.health()).status).toBe("ok");
      const error = await refusal(() => client.users());
      expect(error.status).toBe(401);
      expect(error.message).toContain("ORCID_MOCK_ADMIN_TOKEN");
      expect(error.message).toContain("requires an admin token");
      expect(error.body).toBe('{"error":"unauthorized"}');
    });
  });

  test("a wrong token throws, naming the variable and never the token", async () => {
    const wrong = "w".repeat(64);
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", wrong, async () => {
      const error = await refusal(() => new OrcidMockClient(server.url).reset());
      expect(error.status).toBe(401);
      expect(error.message).toContain("ORCID_MOCK_ADMIN_TOKEN");
      expect(error.message).toContain("refused the admin token");
      expect(error.message).not.toContain(wrong);
      expect(error.body).not.toContain(wrong);
    });
  });
});

describe("a token the mock could never accept", () => {
  const paddings = [
    ["spaces", ` ${token} `],
    ["a newline", `${token}\n`],
  ] as const;

  for (const [label, padded] of paddings) {
    test(`with ${label}, as an option or the variable, throws naming the variable, not the token`, async () => {
      const fromOption = await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, async () =>
        refusal(async () => new OrcidMockClient(server.url, { adminToken: padded })),
      );
      const fromEnv = await withEnv("ORCID_MOCK_ADMIN_TOKEN", padded, async () =>
        refusal(async () => new OrcidMockClient(server.url)),
      );
      for (const error of [fromOption, fromEnv]) {
        expect(error.message).toContain("ORCID_MOCK_ADMIN_TOKEN");
        expect(error.message).toContain("not visible ASCII");
        expect(error.message).not.toContain(token);
      }
    });

    test(`with ${label}, withAdminToken throws an OrcidMockStartError without the token`, () => {
      let thrown: unknown;
      try {
        new OrcidMockContainer().withAdminToken(padded);
      } catch (error) {
        thrown = error;
      }
      expect(thrown).toBeInstanceOf(OrcidMockStartError);
      expect((thrown as Error).message).toContain("ORCID_MOCK_ADMIN_TOKEN");
      expect((thrown as Error).message).not.toContain(token);
    });
  }
});

describe("startOrConnect against a token-guarded mock", () => {
  test("without the token it fails at setup, naming the variable", async () => {
    const failure = await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, () =>
      withEnv("ORCID_MOCK_URL", server.url, () => startOrConnect()),
    ).then(
      () => null,
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(OrcidMockStartError);
    expect((failure as Error).message).toContain(server.url);
    expect((failure as Error).message).toContain("401");
    expect((failure as Error).message).toContain("ORCID_MOCK_ADMIN_TOKEN");
  });

  test("an empty adminToken counts as not given, so the variable applies", async () => {
    const mock = await withEnv("ORCID_MOCK_ADMIN_TOKEN", token, () =>
      withEnv("ORCID_MOCK_URL", server.url, () => startOrConnect({ adminToken: "" })),
    );
    expect((await mock.client.users()).length).toBe(3);
  });
});

describe("resolveAdminToken", () => {
  test("an option wins over the variable, and an empty value counts as none", async () => {
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", "from-env", async () => {
      expect(resolveAdminToken("mine")).toBe("mine");
      expect(resolveAdminToken()).toBe("from-env");
      expect(resolveAdminToken("")).toBe("from-env");
    });
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", "", async () => {
      expect(resolveAdminToken()).toBeUndefined();
    });
    await withEnv("ORCID_MOCK_ADMIN_TOKEN", undefined, async () => {
      expect(resolveAdminToken()).toBeUndefined();
    });
  });
});
