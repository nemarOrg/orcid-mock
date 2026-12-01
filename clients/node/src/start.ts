// `startOrConnect`: use a running orcid-mock when `ORCID_MOCK_URL` names one, and start a
// container otherwise. It lives apart from `testcontainers.ts` so that a run against a running
// instance never loads the `testcontainers` package (an optional peer dependency).
import { OrcidMockClient } from "./client.js";
import { urlFromEnv } from "./shared.js";

/** The mock could not be started or reached; the message says why, and `cause` holds the error. */
export class OrcidMockStartError extends Error {
  override readonly name = "OrcidMockStartError";
}

/** A users file: the path of one on disk, or the parsed object (`{ clients, users }`). */
export type UsersInput = string | Record<string, unknown>;

export interface StartOrConnectOptions {
  /** Image for a container; see `OrcidMockContainer`. Ignored when connecting. */
  image?: string;
  /** Users for a container. Connecting to a running instance cannot apply them, and throws. */
  users?: UsersInput;
  /**
   * The admin token. Default `ORCID_MOCK_ADMIN_TOKEN`. A running instance must have been started
   * with it; a container is started with it as `ADMIN_TOKEN`. Unset or empty: the variable, and
   * with neither, no token, as before.
   */
  adminToken?: string;
}

/** A mock the test can use, wherever it runs. */
export interface OrcidMock {
  readonly baseUrl: string;
  readonly client: OrcidMockClient;
  /** `url` when `ORCID_MOCK_URL` pointed at a running instance, `container` when one was started. */
  readonly mode: "url" | "container";
  /**
   * The address the mock puts in every URL it emits, which is where a browser is sent to sign in:
   * `baseUrl` for a container, and for a running instance whatever `PUBLIC_BASE_URL` it was
   * started with (read from its discovery document), which can differ from `ORCID_MOCK_URL`.
   */
  publicBaseUrl(): Promise<string>;
  /** Stops a container this call started; a running instance is never stopped. */
  stop(): Promise<void>;
}

/**
 * Connects to the instance at `ORCID_MOCK_URL` when that variable is set (the GitHub Action sets
 * it), and starts a container otherwise. A running instance's users cannot be changed from here,
 * so a `users` option with `ORCID_MOCK_URL` set is an error: load the users where the instance
 * starts (the Action's `users-file` input).
 */
export async function startOrConnect(options: StartOrConnectOptions = {}): Promise<OrcidMock> {
  const url = urlFromEnv();
  if (url !== undefined) {
    if (options.users !== undefined) {
      throw new OrcidMockStartError(
        `ORCID_MOCK_URL is set (${url}), so a running orcid-mock is used and its users cannot be set here. Load them where it starts, or unset ORCID_MOCK_URL to start a container.`,
      );
    }
    let client: OrcidMockClient;
    try {
      client =
        options.adminToken === undefined
          ? new OrcidMockClient(url)
          : new OrcidMockClient(url, { adminToken: options.adminToken });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new OrcidMockStartError(reason, { cause: error });
    }
    try {
      await client.health();
    } catch (error) {
      throw new OrcidMockStartError(
        `ORCID_MOCK_URL is set (${url}) but orcid-mock does not answer there`,
        {
          cause: error,
        },
      );
    }
    // Health needs no token, so a missing or wrong one would pass until the test's first admin
    // call; one call that needs it reports that here, with the message that names the variable.
    try {
      await client.users();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new OrcidMockStartError(`ORCID_MOCK_URL is set (${url}): ${reason}`, { cause: error });
    }
    let publicBaseUrl: Promise<string> | undefined;
    return {
      baseUrl: client.baseUrl,
      client,
      mode: "url",
      publicBaseUrl: () => {
        publicBaseUrl ??= client.publicBaseUrl();
        return publicBaseUrl;
      },
      stop: async () => {},
    };
  }

  const { OrcidMockContainer } = await import("./testcontainers.js");
  const container = new OrcidMockContainer(options.image);
  if (options.users !== undefined) container.withUsers(options.users);
  if (options.adminToken !== undefined) container.withAdminToken(options.adminToken);
  const started = await container.start();
  return {
    baseUrl: started.baseUrl,
    client: started.client,
    mode: "container",
    publicBaseUrl: async () => started.baseUrl,
    stop: async () => {
      await started.stop();
    },
  };
}
