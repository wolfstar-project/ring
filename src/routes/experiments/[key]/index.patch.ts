import type { ExperimentUpdateInput } from "#lib/database";
import type { ApiRequest, ApiResponse } from "@wolfstar/plugin-api";
import { Authenticated } from "#lib/api/decorators";
import {
	InvalidDate,
	normalizeOptional,
	parseEditableDate,
	readStringField,
	serializeExperiment,
	toRollout,
} from "#lib/experiments";
import { container } from "@sapphire/pieces";
import { isNullish } from "@sapphire/utilities";
import { HttpCodes } from "@wolfstar/http-framework";
import { Route } from "@wolfstar/plugin-api";

@Authenticated()
export class ExperimentUpdateRoute extends Route {
	public constructor(context: Route.LoaderContext) {
		// A named route takes its path and method from these options, not from its file name.
		super(context, {
			name: "experiments-update-patch",
			route: "/experiments/[key]",
			methods: ["PATCH"],
		});
	}

	public async run(request: ApiRequest, response: ApiResponse) {
		const key = request.params.key;

		let body: Record<string, unknown>;
		try {
			body = (await request.readBodyJson()) as Record<string, unknown>;
		} catch {
			return response
				.status(HttpCodes.BadRequest)
				.json({ success: false, message: "Missing request body" });
		}
		if (isNullish(body) || typeof body !== "object" || Array.isArray(body)) {
			return response.status(HttpCodes.BadRequest).json({
				success: false,
				message: "The request body must be a JSON object",
			});
		}

		const endDate = parseEditableDate(
			readStringField(body, "end-date", "endDate"),
		);
		if (endDate === InvalidDate) {
			return response
				.status(HttpCodes.BadRequest)
				.json({ success: false, message: "The provided end date is invalid." });
		}

		// A concrete new end date must not fall before the stored start date,
		// which would invert the schedule window (expired before it starts).
		if (endDate instanceof Date) {
			const existing = await container.experiments.findById(key);
			if (isNullish(existing)) {
				return response.status(HttpCodes.NotFound).json({
					success: false,
					message: "That experiment does not exist.",
				});
			}
			if (existing.startDate && endDate < existing.startDate) {
				return response.status(HttpCodes.BadRequest).json({
					success: false,
					message: "The end date cannot be before the experiment's start date.",
				});
			}
		}

		const data: ExperimentUpdateInput = {
			name: normalizeOptional(readStringField(body, "name")),
			description: normalizeOptional(readStringField(body, "description")),
			rollout:
				typeof body.rollout === "number" ? toRollout(body.rollout) : undefined,
			enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
			endDate,
		};

		try {
			const experiment = await container.experiments.update(key, data);
			return response
				.status(HttpCodes.OK)
				.json(serializeExperiment(experiment));
		} catch (error) {
			container.logger.error(error);
			return response
				.status(HttpCodes.NotFound)
				.json({ success: false, message: "That experiment does not exist." });
		}
	}
}
