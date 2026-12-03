import type { ApiRequest, ApiResponse } from "@wolfstar/plugin-api";
import { Authenticated } from "#lib/api/decorators";
import { readQuery } from "#lib/api/query";
import { container } from "@sapphire/pieces";
import { isNullishOrEmpty } from "@sapphire/utilities";
import { HttpCodes } from "@wolfstar/http-framework";
import { Route } from "@wolfstar/plugin-api";

@Authenticated()
export class ExperimentResolveRoute extends Route {
	public constructor(context: Route.LoaderContext) {
		// A named route takes its path and method from these options, not from its file name.
		super(context, {
			name: "experiments-resolve-get",
			route: "/experiments/[key]/resolve",
			methods: ["GET"],
		});
	}

	public async run(request: ApiRequest, response: ApiResponse) {
		const key = request.params.key;

		const entityType = readQuery(request, "entityType");
		if (entityType !== "guild" && entityType !== "user") {
			return response
				.status(HttpCodes.BadRequest)
				.json({ success: false, message: "Invalid entity type" });
		}

		const entityId = readQuery(request, "entityId");
		if (isNullishOrEmpty(entityId)) {
			return response
				.status(HttpCodes.BadRequest)
				.json({ success: false, message: "Missing entity ID" });
		}

		const botId = readQuery(request, "botId");

		const result = await container.experiments.resolve(
			key,
			entityType,
			entityId,
			{
				botId,
			},
		);
		return response.status(HttpCodes.OK).json(result);
	}
}
