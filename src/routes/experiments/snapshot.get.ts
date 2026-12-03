import type { ApiRequest, ApiResponse } from "@wolfstar/plugin-api";
import { Authenticated } from "#lib/api/decorators";
import { readQuery } from "#lib/api/query";
import { buildSnapshot, matchesEtag, snapshotEtag } from "#lib/experiments";
import { isNullishOrEmpty } from "@sapphire/utilities";
import { HttpCodes } from "@wolfstar/http-framework";
import { Route } from "@wolfstar/plugin-api";

/// Every experiment a consumer may need, in one answer: the bots and the
/// dashboard read it every minute and resolve against it in memory, instead of
/// asking Ring about each guild or user.
@Authenticated()
export class ExperimentsSnapshotRoute extends Route {
	public constructor(context: Route.LoaderContext) {
		// A named route takes its path and method from these options, not from its file name.
		super(context, {
			name: "experiments-snapshot-get",
			route: "/experiments/snapshot",
			methods: ["GET"],
		});
	}

	public async run(request: ApiRequest, response: ApiResponse) {
		const botId = readQuery(request, "botId");
		const snapshot = await buildSnapshot(
			isNullishOrEmpty(botId) ? null : botId,
		);
		const etag = snapshotEtag(snapshot);

		response.setHeader("etag", etag);
		response.setHeader("cache-control", "private, no-cache");

		if (matchesEtag(request.headers["if-none-match"], etag)) {
			return response.status(HttpCodes.NotModified).end();
		}
		return response.status(HttpCodes.OK).json(snapshot);
	}
}
