/* oxlint-disable no-underscore-dangle -- `_tag` discriminates the result unions */
// Brings the database up to date before a deployment starts. It is the pre-deploy command of Ring:
// a failure here stops the deployment, and the previous one keeps running.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { setup as envRun } from "@wolfstar/env-utilities";
import { Client } from "pg";
import { readMigrationGraph } from "./check-migrations.ts";

/** The tables of the baseline migration. */
const baselineTables = ["experiment", "experiment_override", "guild"];

export type SchemaStep =
	// An empty database, or one that is already signed: its migrations bring it up to date.
	| { _tag: "Migrate" }
	// Prisma 7 made the tables: check them against the baseline and record it first.
	| { _tag: "SignBaseline" };

export function resolveSchemaStep({
	hasTables,
	hasSignature,
}: {
	hasTables: boolean;
	hasSignature: boolean;
}): SchemaStep {
	return hasTables && !hasSignature
		? { _tag: "SignBaseline" }
		: { _tag: "Migrate" };
}

async function readSchemaState(client: Client) {
	const { rows } = await client.query<{
		hasTables: boolean;
		hasSignatures: boolean;
	}>(
		`SELECT
			EXISTS (SELECT FROM unnest($1::text[]) AS "name" WHERE to_regclass('public.' || "name") IS NOT NULL) AS "hasTables",
			to_regclass('prisma.signatures') IS NOT NULL AS "hasSignatures"`,
		[baselineTables],
	);
	const { hasTables, hasSignatures } = rows[0];
	if (!hasSignatures) return { hasTables, hasSignature: false };

	const signatures = await client.query(
		`SELECT FROM prisma.signatures WHERE space = 'app'`,
	);
	return { hasTables, hasSignature: signatures.rows.length > 0 };
}

/**
 * The contract the baseline migration reaches. A Prisma 7 database is signed with it, never with the latest one:
 * the migrations it still lacks would count as applied.
 */
async function readBaselineHash(): Promise<string> {
	const { edges } = await readMigrationGraph(
		new URL("../migrations/app/", import.meta.url),
	);
	const baseline = edges.find(({ from }) => from === null);
	if (!baseline) throw new Error("No migration starts from an empty database.");
	return baseline.to;
}

/** Runs a command of the Prisma CLI. The runtime image has no pnpm, so it calls the binary. */
function runPrisma(url: string, args: readonly string[]): void {
	const root = fileURLToPath(new URL("..", import.meta.url));
	const { status } = spawnSync("node_modules/.bin/prisma", args, {
		cwd: root,
		env: { ...process.env, DATABASE_URL: url },
		stdio: "inherit",
	});
	if (status !== 0)
		throw new Error(`prisma ${args.join(" ")} exited with ${status}.`);
}

async function main() {
	// The files `prisma.config.ts` reads, for a run on a host. Variables that are already set win.
	envRun(new URL("../src/.env", import.meta.url));

	// A transaction pooler does not keep what a migration holds between statements.
	const url = process.env.DATABASE_MIGRATION_URL || process.env.DATABASE_URL;
	if (!url) throw new Error("DATABASE_URL is not set.");

	const client = new Client({ connectionString: url });
	await client.connect();

	try {
		// Held until the connection ends, so two deployments never change the schema at once.
		await client.query(
			`SELECT pg_advisory_lock(hashtextextended('deploy:schema', 0))`,
		);
		const step = resolveSchemaStep(await readSchemaState(client));
		if (step._tag === "SignBaseline") {
			console.log("[deploy] Unsigned database with tables, signing it.");
			// `db sign` only records the signature when the tables satisfy the contract.
			runPrisma(url, [
				"db",
				"sign",
				"--no-advance-ref",
				await readBaselineHash(),
			]);
		}

		runPrisma(url, ["db", "migrate", "--no-advance-ref"]);
	} finally {
		await client.end();
	}
}

await main();
