import type { ApiRequest, ApiResponse } from "@wolfstar/plugin-api";
import { Authenticated } from "#lib/api/decorators";
import { readQuery } from "#lib/api/query";
import {
	buildListWhere,
	isExperimentListStatus,
	serializeExperiment,
} from "#lib/experiments";
import { container } from "@sapphire/pieces";
import { HttpCodes } from "@wolfstar/http-framework";
import { Route } from "@wolfstar/plugin-api";

const ExperimentsPerPage = 10;

@Authenticated()
export class ExperimentsListRoute extends Route {
	public constructor(context: Route.LoaderContext) {
		// A named route takes its path and method from these options, not from its file name.
		super(context, {
			name: "experiments-list-get",
			route: "/experiments",
			methods: ["GET"],
		});
	}

	public async run(request: ApiRequest, response: ApiResponse) {
		const category = readQuery(request, "category");
		const botId = readQuery(request, "bot-id");
		const status = readQuery(request, "status") ?? "all";

		const where = buildListWhere(
			{
				category,
				botId,
				status: isExperimentListStatus(status) ? status : null,
			},
			new Date(),
		);

		const parsedPage = Number(readQuery(request, "page"));
		const page = Number.isFinite(parsedPage)
			? Math.max(1, Math.trunc(parsedPage))
			: 1;

		const [total, experiments] = await Promise.all([
			container.experiments.count(where),
			container.experiments.list({
				where,
				skip: (page - 1) * ExperimentsPerPage,
				take: ExperimentsPerPage,
			}),
		]);

		const totalPages = Math.max(1, Math.ceil(total / ExperimentsPerPage));
		return response.status(HttpCodes.OK).json({
			page,
			totalPages,
			total,
			experiments: experiments.map(serializeExperiment),
		});
	}
}
