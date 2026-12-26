// Compiles src/main.ts into one standalone binary per platform with `bun build --compile`, and
// writes dist/SHA256SUMS next to them. Every binary embeds the Bun runtime, the dependencies, the
// starter fixture (a TypeScript constant), and the version from package.json, so nothing needs
// installing to run one.
//
//   bun scripts/build-binaries.ts                          every target
//   bun scripts/build-binaries.ts --target linux-x64       one or more targets (repeat the flag)
//   bun scripts/build-binaries.ts --out some/dir           default: dist
//
// Cross-compiling downloads the target's Bun runtime on first use, so the machine needs network
// access unless the target matches the host. Nothing here publishes anything.
import { mkdir, readdir, rm } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { parseArgs } from "node:util";

interface Target {
  /** The suffix of the output file and the value of --target. */
  name: string;
  /** What `bun build --target` calls it. */
  bun: string;
  /** Windows binaries carry .exe. */
  ext: string;
}

const TARGET_NAMES = [
  "linux-x64",
  "linux-arm64",
  "linux-x64-musl",
  "linux-arm64-musl",
  "darwin-x64",
  "darwin-arm64",
  "windows-x64",
  "windows-arm64",
] as const;

export const TARGETS: readonly Target[] = TARGET_NAMES.map((name) => ({
  name,
  bun: `bun-${name}`,
  ext: name.startsWith("windows-") ? ".exe" : "",
}));

const ROOT = resolve(import.meta.dir, "..");

/** `-baseline` and `-modern` resolve to the same binary in Bun 1.5, so they are not built. */
async function compile(target: Target, outDir: string): Promise<string> {
  const outfile = join(outDir, `orcid-mock-${target.name}${target.ext}`);
  console.log(`building ${outfile}`);
  const child = Bun.spawn(
    [
      process.execPath,
      "build",
      "src/main.ts",
      "--compile",
      "--minify",
      // Leaves out Bun's own command line (the package manager, bundler, and test runner), which
      // nearly halves the file. Without ahead-of-time compilation it removes only that, not the
      // runtime APIs (https://bun.com/docs/compiler/size, read 2026-12-25). Bun calls the flag
      // experimental, so recheck a compiled binary at every Bun bump (RELEASING.md, "Pins").
      "--trim",
      `--target=${target.bun}`,
      // A binary run from an arbitrary directory must not pick up that directory's .env or
      // bunfig.toml: the server is configured by flags and PUBLIC_BASE_URL and friends only.
      "--no-compile-autoload-dotenv",
      "--no-compile-autoload-bunfig",
      "--outfile",
      outfile,
    ],
    { cwd: ROOT, stdout: "inherit", stderr: "inherit", stdin: "ignore" },
  );
  const code = await child.exited;
  if (code !== 0) throw new Error(`bun build failed for ${target.name} (exit ${code})`);
  return outfile;
}

/**
 * A build whose target is the host's own platform leaves a read-only copy of the Bun runtime,
 * `.<hash>-00000000.bun-build`, in the working directory. Remove the ones this run left behind.
 */
async function strayTemporaries(): Promise<Set<string>> {
  return new Set((await readdir(ROOT)).filter((name) => name.endsWith(".bun-build")));
}

/** Streams the file through the hash, so a binary of up to 94 MB is never held in memory whole. */
async function sha256(path: string): Promise<string> {
  const hasher = new Bun.CryptoHasher("sha256");
  for await (const chunk of Bun.file(path).stream()) hasher.update(chunk);
  return hasher.digest("hex");
}

/** `sha256sum -c` format: the digest, two spaces, the bare file name; sorted, one per line. */
async function writeChecksums(outDir: string, built: string[]): Promise<string[]> {
  const lines: string[] = [];
  for (const file of [...built].sort()) lines.push(`${await sha256(file)}  ${basename(file)}`);
  await Bun.write(join(outDir, "SHA256SUMS"), `${lines.join("\n")}\n`);
  return lines;
}

/**
 * Deletes this script's own earlier output, so that what is in the directory afterwards is exactly
 * what SHA256SUMS lists: a stale binary from an earlier run would otherwise ship without a checksum.
 */
async function removeEarlierOutput(outDir: string): Promise<void> {
  for (const name of await readdir(outDir)) {
    if (name === "SHA256SUMS" || name.startsWith("orcid-mock-")) {
      await rm(join(outDir, name), { force: true });
    }
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { target: { type: "string", multiple: true }, out: { type: "string" } },
  });
  const wanted = values.target ?? [];
  const targets: Target[] = [];
  for (const name of wanted.length === 0 ? TARGET_NAMES : wanted) {
    const target = TARGETS.find((candidate) => candidate.name === name);
    if (target === undefined) {
      throw new Error(
        `unknown target ${JSON.stringify(name)}; choose from ${TARGET_NAMES.join(", ")}`,
      );
    }
    targets.push(target);
  }

  const outDir = resolve(ROOT, values.out ?? "dist");
  await mkdir(outDir, { recursive: true });
  await removeEarlierOutput(outDir);
  const before = await strayTemporaries();
  const built: string[] = [];
  for (const target of targets) built.push(await compile(target, outDir));
  for (const name of await strayTemporaries()) {
    if (!before.has(name)) await rm(join(ROOT, name), { force: true });
  }
  const lines = await writeChecksums(outDir, built);
  console.log(`\n${join(outDir, "SHA256SUMS")}\n${lines.join("\n")}`);
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
