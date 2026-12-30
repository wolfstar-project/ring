// Starts the built bot with throwaway settings and fails unless it serves both
// HTTP ports. Lint and build cannot catch errors that only happen at startup.
import { spawn } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const httpPort = 33_000;
const apiPort = 33_001;
const timeoutMs = 30_000;
const requestTimeoutMs = 5_000;

const { publicKey, privateKey } = generateKeyPairSync("ed25519");

const bot = spawn(
	process.execPath,
	["--import", "./scripts/check-boot-preload.ts", "dist/main.mjs"],
	{
		env: {
			...process.env,
			CLIENT_VERSION: "0.0.0",
			DISCORD_CLIENT_ID: "123456789012345678",
			DISCORD_TOKEN: "boot.check.token",
			DISCORD_PUBLIC_KEY: publicKey
				.export({ format: "der", type: "spki" })
				.subarray(-32)
				.toString("hex"),
			REGISTRY_GUILD_ID: "",
			SENTRY_DSN: "",
			HTTP_ADDRESS: "127.0.0.1",
			HTTP_PORT: String(httpPort),
			API_ADDRESS: "127.0.0.1",
			API_PORT: String(apiPort),
			INTERNAL_API_STARYL_TOKEN: "boot-check",
			INTERNAL_API_WOLFSTAR_TOKEN: "boot-check",
			// Nothing listens on port 1: the check needs no database or Redis.
			REDIS_HOST: "127.0.0.1",
			REDIS_PORT: "1",
			DATABASE_URL: "postgresql://boot:check@127.0.0.1:1/boot",
		},
		stdio: ["ignore", "pipe", "pipe"],
	},
);

let output = "";
bot.stdout.on("data", (chunk) => (output += chunk));
bot.stderr.on("data", (chunk) => (output += chunk));

function ping(): Promise<Response> {
	const body = JSON.stringify({ type: 1 });
	const timestamp = String(Math.floor(Date.now() / 1000));
	return fetch(`http://127.0.0.1:${httpPort}/`, {
		method: "POST",
		signal: AbortSignal.timeout(requestTimeoutMs),
		body,
		headers: {
			"content-type": "application/json",
			"x-signature-timestamp": timestamp,
			"x-signature-ed25519": sign(
				null,
				Buffer.from(timestamp + body),
				privateKey,
			).toString("hex"),
		},
	});
}

async function probe(): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	// Ready: the stores loaded. The PUT: every command serialised and registered.
	const registered = /\[boot\] discord PUT \S+\/commands/;
	while (!output.includes("Ready") || !registered.test(output)) {
		if (bot.exitCode !== null) throw new Error(`exited with ${bot.exitCode}`);
		if (Date.now() > deadline) throw new Error("not ready in time");
		// oxlint-disable-next-line no-await-in-loop -- polling until the bot is up
		await sleep(100);
	}

	const interaction = await ping();
	if (interaction.status !== 200) {
		throw new Error(`interaction PING answered ${interaction.status}`);
	}

	// An API route without credentials: 401 proves the routes are served.
	const api = await fetch(
		`http://127.0.0.1:${apiPort}/guilds/123456789012345678`,
		{ signal: AbortSignal.timeout(requestTimeoutMs) },
	);
	if (api.status !== 401) {
		throw new Error(`API without credentials answered ${api.status}`);
	}

	if (bot.exitCode !== null) throw new Error(`exited with ${bot.exitCode}`);
}

try {
	await probe();
	console.log("[boot] the bot started and served both HTTP ports.");
} catch (error) {
	console.error(output.slice(-4000));
	console.error(`[boot] ${error instanceof Error ? error.message : error}`);
	process.exitCode = 1;
} finally {
	bot.kill("SIGKILL");
}
