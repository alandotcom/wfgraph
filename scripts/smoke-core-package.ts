import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const core = resolve(root, "packages/core");
const temporaryDirectory = mkdtempSync(resolve(tmpdir(), "wfgraph-core-pack-"));

function openAndVerifySqlite(
  importPath: string,
  filename: string,
  expectedMigrationCount: number
): void {
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
        import { DatabaseSync } from "node:sqlite";
        const { wfSqlite } = await import(${JSON.stringify(importPath)});

        const filename = ${JSON.stringify(filename)};
        const expectedMigrationCount = ${expectedMigrationCount};
        const persistence = await wfSqlite({ filename }).open({
          seal: JSON.stringify,
          open: () => { throw new Error("unused"); },
        });
        await persistence.close();

        const database = new DatabaseSync(filename, { readOnly: true });
        const journal = database.prepare(
          "select count(*) as total from __wfgraph_sqlite_migrations"
        ).get();
        database.close();
        if (journal?.total !== expectedMigrationCount) {
          throw new Error(
            "The packed SQLite migration journal has " +
              (journal?.total ?? "unknown") +
              " entries; expected " +
              expectedMigrationCount
          );
        }
      `,
    ],
    { cwd: temporaryDirectory, stdio: "inherit" }
  );
}

/**
 * Imports each entry the packed manifest's `exports` map names, except
 * `./inngest`, in an install that holds no `inngest`. `inngest` is an optional
 * peer dependency, so a host that never installed it must still load every
 * other entry; an entry whose chunks reach the SDK fails here with
 * ERR_MODULE_NOT_FOUND.
 */
function importEveryEntryButInngest(): void {
  const manifest: unknown = JSON.parse(
    readFileSync(
      resolve(temporaryDirectory, "node_modules/@wfgraph/core/package.json"),
      "utf8"
    )
  );
  const exportsMap =
    typeof manifest === "object" && manifest !== null && "exports" in manifest
      ? manifest.exports
      : undefined;
  if (typeof exportsMap !== "object" || exportsMap === null) {
    throw new Error("The packed @wfgraph/core manifest has no exports map");
  }
  const specifiers = Object.keys(exportsMap)
    .filter((subpath) => subpath !== "./inngest")
    .map((subpath) => `@wfgraph/core${subpath.slice(1)}`);
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
        const inngest = await import("inngest").then(
          () => true,
          (error) => error.code !== "ERR_MODULE_NOT_FOUND"
        );
        if (inngest) {
          throw new Error("The smoke install resolves inngest, so it cannot show the entries load without it");
        }
        for (const specifier of ${JSON.stringify(specifiers)}) {
          await import(specifier);
        }
      `,
    ],
    { cwd: temporaryDirectory, stdio: "inherit" }
  );
  console.log(
    `Loaded ${specifiers.length} @wfgraph/core entries without inngest installed`
  );
}

/**
 * Runs one script through the sandbox the packed `@wfgraph/core/openai` entry
 * hands the built-in agent, which compiles QuickJS from the `quickjs-wasi`
 * binary the install resolves. The sandbox is read under the brand
 * `agentModel` stores a provider's settings at, since no entry exports it.
 */
function runScriptThroughPackedProvider(): void {
  execFileSync(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      `
        import { createRequire } from "node:module";
        import { pathToFileURL } from "node:url";
        const { wfOpenAi } = await import("@wfgraph/core/openai");
        const fromCore = createRequire(import.meta.resolve("@wfgraph/core/openai"));
        const { Effect } = await import(pathToFileURL(fromCore.resolve("effect")).href);
        const settings = wfOpenAi({ apiKey: "smoke" })[Symbol.for("@wfgraph/core/agent-model")];
        const outcome = await Effect.runPromise(
          settings.sandbox.run({
            source: "return 1 + 2;",
            prelude: "",
            hostFunctions: {},
            memoryLimitBytes: 8 * 1024 * 1024,
            timeoutMs: 1000,
            maxInterruptChecks: 100000,
          })
        );
        if (outcome.status !== "returned" || outcome.value !== 3) {
          throw new Error("The packed provider's sandbox answered " + JSON.stringify(outcome));
        }
      `,
    ],
    { cwd: temporaryDirectory, stdio: "inherit" }
  );
  console.log("Ran a script through the packed @wfgraph/core/openai sandbox");
}

/**
 * Bundles a Worker that imports `@wfgraph/core/openai` from the packed install
 * with wrangler, which resolves the entry's `workerd` export condition. The
 * bundle must carry the Worker sandbox and import the QuickJS interpreter as
 * a `.wasm` module wrangler writes beside it, and must not carry the Node
 * sandbox, which compiles WebAssembly from bytes and cannot run on a Worker.
 */
function bundleWorkerFromPackedProvider(): void {
  writeFileSync(
    resolve(temporaryDirectory, "smoke-worker.mjs"),
    `import { wfOpenAi } from "@wfgraph/core/openai";
export default { fetch: () => new Response(typeof wfOpenAi) };
`
  );
  const outdir = resolve(temporaryDirectory, "smoke-worker-out");
  execFileSync(
    resolve(core, "node_modules/.bin/wrangler"),
    [
      "deploy",
      "smoke-worker.mjs",
      "--dry-run",
      `--outdir=${outdir}`,
      "--name=wfgraph-smoke",
      "--compatibility-date=2026-11-01",
      "--compatibility-flags=nodejs_compat",
    ],
    {
      cwd: temporaryDirectory,
      stdio: "inherit",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    }
  );
  const wasm = readdirSync(outdir).filter((file) => file.endsWith(".wasm"));
  const bundle = readFileSync(resolve(outdir, "smoke-worker.js"), "utf8");
  if (wasm.length !== 1 || !bundle.includes(`from "./${wasm[0]}"`)) {
    throw new Error(
      "The packed @wfgraph/core/openai Worker bundle does not import the QuickJS interpreter as a wasm module"
    );
  }
  if (
    !bundle.includes("quickjs-sandbox-workerd") ||
    bundle.includes("quickjs-sandbox-node")
  ) {
    throw new Error(
      "The packed @wfgraph/core/openai Worker bundle must carry the Worker sandbox and not the Node one, which a Worker cannot run"
    );
  }
  console.log(
    "Bundled the packed @wfgraph/core/openai entry for a Worker with wrangler"
  );
}

try {
  execFileSync("pnpm", ["pack", "--pack-destination", temporaryDirectory], {
    cwd: core,
    stdio: "inherit",
  });
  const tarball = readdirSync(temporaryDirectory).find((file) =>
    file.endsWith(".tgz")
  );
  if (tarball === undefined) {
    throw new Error("pnpm pack did not produce an @wfgraph/core tarball");
  }

  writeFileSync(
    resolve(temporaryDirectory, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: {
        "@wfgraph/core": `file:${resolve(temporaryDirectory, tarball)}`,
      },
    })
  );
  writeFileSync(
    resolve(temporaryDirectory, "pnpm-workspace.yaml"),
    "allowBuilds:\n  msgpackr-extract: false\n  protobufjs: true\n"
  );
  execFileSync("pnpm", ["install"], {
    cwd: temporaryDirectory,
    stdio: "inherit",
  });

  importEveryEntryButInngest();
  runScriptThroughPackedProvider();
  bundleWorkerFromPackedProvider();

  const packagedSqliteMigrationCount = readdirSync(
    resolve(temporaryDirectory, "node_modules/@wfgraph/core/drizzle-sqlite"),
    { withFileTypes: true }
  ).filter((entry) => entry.isDirectory()).length;

  openAndVerifySqlite(
    "@wfgraph/core/sqlite",
    "./smoke.sqlite",
    packagedSqliteMigrationCount
  );

  const bundledEntry = resolve(temporaryDirectory, "sqlite-bundle.mjs");
  execFileSync(
    resolve(root, "node_modules/.bin/esbuild"),
    [
      "node_modules/@wfgraph/core/dist/sqlite.js",
      "--bundle",
      "--platform=node",
      "--format=esm",
      `--outfile=${bundledEntry}`,
    ],
    { cwd: temporaryDirectory, stdio: "inherit" }
  );
  openAndVerifySqlite(
    bundledEntry,
    "./bundled-smoke.sqlite",
    packagedSqliteMigrationCount
  );

  console.log("Packed and bundled @wfgraph/core SQLite entries migrated");
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
