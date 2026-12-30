// Loaded with `--import` by scripts/check-boot.ts: answers every Discord REST call
// locally, so booting the bot needs no token and no network.
import { DefaultRestOptions } from "@discordjs/rest";

DefaultRestOptions.makeRequest = (url, init) => {
	console.log(`[boot] discord ${init.method} ${new URL(url).pathname}`);
	return Promise.resolve(Response.json([]));
};
