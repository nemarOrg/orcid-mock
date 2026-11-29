// What every helper agrees on: which image to run and when to use a running instance instead.
// Internal; the package's exports map does not list this file.
import pkg from "../package.json" with { type: "json" };

/** The image repository without a tag. */
export const IMAGE_REPOSITORY = "ghcr.io/nemarorg/orcid-mock";

/** The port the mock listens on inside the container, fixed by the image. */
export const CONTAINER_PORT = 9700;

/** Where a users file lands inside the container. */
export const CONTAINER_USERS_PATH = "/fixtures/users.json";

/**
 * The image that matches this package: helpers are released in lockstep with the server, so the
 * helper's own version is the image tag.
 */
export function defaultImage(): string {
  return `${IMAGE_REPOSITORY}:${pkg.version}`;
}

/** An explicit option wins over `ORCID_MOCK_IMAGE`, which wins over the default. */
export function resolveImage(option?: string): string {
  if (option !== undefined && option !== "") return option;
  const fromEnv = process.env.ORCID_MOCK_IMAGE;
  return fromEnv !== undefined && fromEnv !== "" ? fromEnv : defaultImage();
}

/**
 * The address of a running instance from `ORCID_MOCK_URL` (the GitHub Action sets it), or
 * undefined when the variable is unset or empty.
 */
export function urlFromEnv(): string | undefined {
  const url = process.env.ORCID_MOCK_URL;
  return url === undefined || url === "" ? undefined : url;
}

/** The variable a helper reads the admin token from when no option names one. */
export const ADMIN_TOKEN_VARIABLE = "ORCID_MOCK_ADMIN_TOKEN";

/**
 * The token a helper sends: a non-empty option, else a non-empty `ORCID_MOCK_ADMIN_TOKEN`, else
 * undefined, so the admin calls carry no token, which a mock started without one expects. An empty
 * option counts as not given, in every entry point, so the variable still applies.
 */
export function resolveAdminToken(option?: string): string | undefined {
  if (option !== undefined && option !== "") return option;
  const fromEnv = process.env[ADMIN_TOKEN_VARIABLE];
  return fromEnv !== undefined && fromEnv !== "" ? fromEnv : undefined;
}

/**
 * Why a token cannot be sent, or undefined when it can. The server accepts only visible American
 * Standard Code for Information Interchange (ASCII) characters, so a space or a line ending (a
 * file read with its newline) is refused here, before it reaches a header or an error message.
 * The message names the variable and never the value.
 */
export function adminTokenProblem(token: string | undefined): string | undefined {
  if (token === undefined || /^[\x21-\x7e]+$/.test(token)) return undefined;
  return `the admin token (${ADMIN_TOKEN_VARIABLE} or the adminToken option) holds a character that is not visible ASCII, such as a space or a line ending; the mock accepts only visible ASCII characters`;
}
