// oxlint-disable no-underscore-dangle -- `_tag` is the discriminant of tagged unions.
import type { ExperimentsAction, ExperimentsView } from "#lib/experiments";
import {
	asUpdate,
	buildDeleteConfirmView,
	buildExperimentView,
	buildListView,
	buildMessageView,
	decodeAction,
	isExperimentListStatus,
	loadExperimentListPage,
	NeutralColor,
	toRollout,
} from "#lib/experiments";
import { isNullish } from "@sapphire/utilities";
import { envParseArray } from "@wolfstar/env-utilities";
import { InteractionHandler } from "@wolfstar/http-framework";
import { MessageFlags } from "discord-api-types/v10";

/// Handles the buttons and overflow menu items of the `/experiments` views.
/// Each click re-renders the ephemeral message in place.
export class UserInteractionHandler extends InteractionHandler {
	public override async run(
		interaction: InteractionHandler.Interaction,
		customIdValue: unknown,
	) {
		// The views are ephemeral, but the owner list can change while one is
		// still open, so every click is checked again.
		if (!envParseArray("CLIENT_OWNERS").includes(interaction.user.id)) {
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});
		}

		const action = decodeAction(customIdValue);
		if (action === null) {
			return interaction.reply({
				content: "This action is no longer available.",
				flags: MessageFlags.Ephemeral,
			});
		}

		const deferred = await interaction.deferUpdate();
		const view = await this.#render(action).catch((error: unknown) => {
			this.container.logger.error(
				`[experiments] failed to run the "${action._tag}" action`,
				error,
			);
			return buildMessageView(
				"The action failed. The experiment may have changed or been deleted.",
			);
		});
		return deferred.update(asUpdate(view));
	}

	async #render(action: ExperimentsAction): Promise<ExperimentsView> {
		const { experiments } = this.container;
		const now = new Date();

		if (action._tag === "page") {
			const status = isExperimentListStatus(action.status)
				? action.status
				: null;
			const listPage = await loadExperimentListPage(
				experiments,
				{ category: action.category, status, botId: action.botId },
				action.page,
				now,
			);
			return buildListView(listPage, now);
		}

		const experiment = await experiments.findById(action.key);
		if (isNullish(experiment)) {
			return buildMessageView(`\`${action.key}\` does not exist anymore.`);
		}

		switch (action._tag) {
			case "view":
				return buildExperimentView({
					experiment,
					overrideCount: await experiments.countOverrides(experiment.id),
					now,
				});
			case "toggle": {
				const updated = await experiments.update(experiment.id, {
					enabled: !experiment.enabled,
				});
				return buildExperimentView({
					experiment: updated,
					overrideCount: await experiments.countOverrides(experiment.id),
					now,
					notice: `Experiment ${updated.enabled ? "enabled" : "disabled"}.`,
				});
			}
			case "rollout": {
				const updated = await experiments.update(experiment.id, {
					rollout: toRollout(action.percent),
				});
				return buildExperimentView({
					experiment: updated,
					overrideCount: await experiments.countOverrides(experiment.id),
					now,
					notice: `Rollout set to ${action.percent}%.`,
				});
			}
			case "confirm-delete":
				return buildDeleteConfirmView(
					experiment,
					await experiments.countOverrides(experiment.id),
				);
			case "delete":
				await experiments.delete(experiment.id);
				return buildMessageView(
					`Deleted experiment \`${experiment.id}\`.`,
					NeutralColor,
				);
		}
	}
}
