import type { Experiment, ExperimentUpdateInput } from "#lib/database";
import type { ExperimentListStatus } from "#lib/experiments";
import {
	BotChoices,
	ExperimentCategories,
	FirstListPosition,
	ExperimentBucket,
	asReply,
	buildExperimentKey,
	buildExperimentView,
	buildListView,
	buildMessageView,
	loadExperimentListPage,
	NeutralColor,
	toRollout,
} from "#lib/experiments";
import {
	SlashCommandIntegerOption,
	SlashCommandStringOption,
} from "@discordjs/builders";
import { isNullish, isNullishOrEmpty } from "@sapphire/utilities";
import { envParseArray } from "@wolfstar/env-utilities";
import {
	Command,
	RegisterCommand,
	RegisterSubcommand,
} from "@wolfstar/http-framework";
import {
	ApplicationIntegrationType,
	MessageFlags,
} from "discord-api-types/v10";

@RegisterCommand((builder) =>
	builder
		.setName("experiments")
		.setDescription("Manage WolfStar Network feature-flag experiments")
		.setIntegrationTypes(ApplicationIntegrationType.GuildInstall)
		// Owner-only command (every subcommand is gated by `isOwner`). `0n`
		// hides it from the Discord client UI for all non-admin members instead
		// of advertising it to anyone with Manage Guild and rejecting at runtime.
		.setDefaultMemberPermissions(0n),
)
export class UserCommand extends Command {
	@RegisterSubcommand((builder) =>
		builder
			.setName("create")
			.setDescription("Creates a new experiment")
			.addStringOption(getNameOption(true))
			.addStringOption(getCategoryOption())
			.addStringOption(getEntityTypeOption(true))
			.addStringOption(getDescriptionOption())
			.addIntegerOption(getRolloutOption())
			.addStringOption(
				getDateOption("start-date", "When the experiment starts"),
			)
			.addStringOption(getDateOption("end-date", "When the experiment ends"))
			.addStringOption(getBotIdOption()),
	)
	public async create(
		interaction: Command.ChatInputInteraction,
		options: CreateOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		const startDate = parseDate(options["start-date"]);
		const endDate = parseDate(options["end-date"]);
		if (startDate === Invalid || endDate === Invalid) {
			return interaction.reply({
				content: "One of the provided dates is invalid.",
				flags: MessageFlags.Ephemeral,
			});
		}
		if (startDate && endDate && endDate < startDate) {
			return interaction.reply({
				content: "The end date cannot be before the start date.",
				flags: MessageFlags.Ephemeral,
			});
		}

		const botId = normalizeOptional(options["bot-id"]);
		const id = buildExperimentKey({
			category: options.category,
			name: options.name,
			botId,
		});

		let created;
		try {
			created = await this.container.experiments.create({
				id,
				name: options.name,
				description: normalizeOptional(options.description) ?? null,
				category: options.category,
				entityType: toEntityType(options["entity-type"]),
				rollout: toRollout(options.rollout),
				startDate,
				endDate,
				createdBy: interaction.user.id,
				botId: botId ?? null,
			});
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply({
				content: `I could not create the experiment. A flag with the key \`${id}\` may already exist.`,
				flags: MessageFlags.Ephemeral,
			});
		}

		return interaction.reply(
			asReply(
				buildExperimentView({
					experiment: created,
					overrideCount: 0,
					now: new Date(),
					list: FirstListPosition,
					notice: "Experiment created.",
				}),
			),
		);
	}

	@RegisterSubcommand((builder) =>
		builder
			.setName("edit")
			.setDescription("Edits an existing experiment")
			.addStringOption(getExperimentOption())
			.addStringOption(getNameOption(false))
			.addStringOption(getDescriptionOption())
			.addIntegerOption(getRolloutOption())
			.addBooleanOption((option) =>
				option
					.setName("enabled")
					.setDescription("Toggle the experiment on or off"),
			)
			.addStringOption(
				getDateOption("end-date", "Update the expiry date", true),
			),
	)
	public async edit(
		interaction: Command.ChatInputInteraction,
		options: EditOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		const endDate = parseEditableDate(options["end-date"]);
		if (endDate === Invalid) {
			return interaction.reply({
				content: "The provided end date is invalid.",
				flags: MessageFlags.Ephemeral,
			});
		}

		// A concrete new end date must not fall before the stored start date,
		// which would invert the schedule window (expired before it starts).
		if (endDate instanceof Date) {
			const existing = await this.container.experiments.findById(
				options.experiment,
			);
			if (isNullish(existing)) {
				return interaction.reply({
					content: `I could not edit \`${options.experiment}\`; it may not exist.`,
					flags: MessageFlags.Ephemeral,
				});
			}
			if (existing.startDate && endDate < existing.startDate) {
				return interaction.reply({
					content: "The end date cannot be before the experiment's start date.",
					flags: MessageFlags.Ephemeral,
				});
			}
		}

		const data: ExperimentUpdateInput = {
			name: normalizeOptional(options.name),
			description: normalizeOptional(options.description),
			rollout: isNullish(options.rollout)
				? undefined
				: toRollout(options.rollout),
			enabled: options.enabled,
			endDate,
		};

		let updated;
		try {
			updated = await this.container.experiments.update(
				options.experiment,
				data,
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply({
				content: `I could not edit \`${options.experiment}\`; it may not exist.`,
				flags: MessageFlags.Ephemeral,
			});
		}

		return this.replyWithExperiment(
			interaction,
			updated,
			"Experiment updated.",
		);
	}

	@RegisterSubcommand((builder) =>
		builder
			.setName("delete")
			.setDescription("Permanently deletes an experiment and its overrides")
			.addStringOption(getExperimentOption())
			.addStringOption((option) =>
				option
					.setName("confirm")
					.setDescription("Type the experiment key exactly to confirm")
					.setRequired(true),
			),
	)
	public async delete(
		interaction: Command.ChatInputInteraction,
		options: DeleteOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		if (options.confirm !== options.experiment) {
			return interaction.reply({
				content:
					"The confirmation does not match the experiment key. Deletion aborted.",
				flags: MessageFlags.Ephemeral,
			});
		}

		try {
			await this.container.experiments.delete(options.experiment);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply({
				content: `I could not delete \`${options.experiment}\`; it may not exist.`,
				flags: MessageFlags.Ephemeral,
			});
		}

		return interaction.reply(
			asReply(
				buildMessageView(`Deleted experiment \`${options.experiment}\`.`, {
					color: NeutralColor,
					list: FirstListPosition,
				}),
			),
		);
	}

	@RegisterSubcommand((builder) =>
		builder
			.setName("override")
			.setDescription("Sets or removes a manual override for a guild or user")
			.addStringOption(getExperimentOption())
			.addStringOption((option) =>
				option
					.setName("action")
					.setDescription("Whether to set or remove the override")
					.setRequired(true)
					.addChoices(
						{ name: "Set", value: "set" },
						{ name: "Remove", value: "remove" },
					),
			)
			.addStringOption((option) =>
				option
					.setName("entity-type")
					.setDescription("Whether the override targets a guild or a user")
					.setRequired(true)
					.addChoices(
						{ name: "Guild", value: "guild" },
						{ name: "User", value: "user" },
					),
			)
			.addStringOption((option) =>
				option
					.setName("entity-id")
					.setDescription("The Discord guild ID or user ID")
					.setMinLength(17)
					.setMaxLength(20)
					.setRequired(true),
			)
			.addStringOption((option) =>
				option
					.setName("bucket")
					.setDescription("The bucket to force (required when setting)")
					.addChoices(
						{ name: "Eligible (0)", value: "eligible" },
						{ name: "Not Eligible (1)", value: "not-eligible" },
						{ name: "Override (2)", value: "override" },
					),
			)
			.addStringOption((option) =>
				option.setName("reason").setDescription("Audit trail note"),
			),
	)
	public async override(
		interaction: Command.ChatInputInteraction,
		options: OverrideOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		const entityType = options["entity-type"] === "guild" ? "GUILD" : "USER";
		const entityId = options["entity-id"];

		if (options.action === "remove") {
			const count = await this.container.experiments.removeOverride(
				options.experiment,
				entityType,
				entityId,
			);
			const notice =
				count === 0
					? "There was no override to remove."
					: `Removed the override for \`${entityId}\`.`;
			const experiment = await this.container.experiments.findById(
				options.experiment,
			);
			if (isNullish(experiment)) {
				return interaction.reply({
					content: notice,
					flags: MessageFlags.Ephemeral,
				});
			}
			return this.replyWithExperiment(interaction, experiment, notice);
		}

		const bucket = toBucketValue(options.bucket);
		if (bucket === null) {
			return interaction.reply({
				content: "A bucket is required when setting an override.",
				flags: MessageFlags.Ephemeral,
			});
		}

		// Reject overrides whose entity type does not match the experiment's
		// scope: the resolver's scope guard would never look them up, so they
		// would silently never apply. `BOTH` accepts either entity type.
		const experiment = await this.container.experiments.findById(
			options.experiment,
		);
		if (isNullish(experiment)) {
			return interaction.reply({
				content: `\`${options.experiment}\` does not exist.`,
				flags: MessageFlags.Ephemeral,
			});
		}
		if (
			experiment.entityType !== "BOTH" &&
			experiment.entityType !== entityType
		) {
			return interaction.reply({
				content: `This experiment targets ${experiment.entityType.toLowerCase()} entities; a ${options["entity-type"]} override would never apply.`,
				flags: MessageFlags.Ephemeral,
			});
		}

		try {
			await this.container.experiments.setOverride({
				experimentId: options.experiment,
				entityType,
				entityId,
				bucket,
				reason: normalizeOptional(options.reason) ?? null,
				createdBy: interaction.user.id,
			});
		} catch (error) {
			this.container.logger.error(error);
			return interaction.reply({
				content: `I could not set the override; \`${options.experiment}\` may not exist.`,
				flags: MessageFlags.Ephemeral,
			});
		}

		return this.replyWithExperiment(
			interaction,
			experiment,
			`Set the override for \`${entityId}\`.`,
		);
	}

	@RegisterSubcommand((builder) =>
		builder
			.setName("list")
			.setDescription("Lists experiments with optional filters")
			.addStringOption(getCategoryFilterOption())
			.addStringOption((option) =>
				option
					.setName("status")
					.setDescription("Filter by status")
					.addChoices(
						{ name: "Active", value: "active" },
						{ name: "Disabled", value: "disabled" },
						{ name: "Expired", value: "expired" },
						{ name: "All", value: "all" },
					),
			)
			.addStringOption(getBotIdOption()),
	)
	public async list(
		interaction: Command.ChatInputInteraction,
		options: ListOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		const now = new Date();
		// Pages change through the Previous and Next buttons, as in WolfStar.
		const listPage = await loadExperimentListPage(
			this.container.experiments,
			{
				page: 1,
				filters: {
					category: normalizeOptional(options.category) ?? null,
					status: options.status ?? null,
					botId: normalizeOptional(options["bot-id"]) ?? null,
				},
			},
			now,
		);
		return interaction.reply(asReply(buildListView(listPage, now)));
	}

	@RegisterSubcommand((builder) =>
		builder
			.setName("info")
			.setDescription("Shows full details for a single experiment")
			.addStringOption(getExperimentOption()),
	)
	public async info(
		interaction: Command.ChatInputInteraction,
		options: InfoOptions,
	) {
		if (!UserCommand.ClientOwners.includes(interaction.user.id))
			return interaction.reply({
				content: "You cannot use this command.",
				flags: MessageFlags.Ephemeral,
			});

		const experiment = await this.container.experiments.findById(
			options.experiment,
		);
		if (isNullish(experiment)) {
			return interaction.reply({
				content: "That experiment does not exist.",
				flags: MessageFlags.Ephemeral,
			});
		}

		return this.replyWithExperiment(interaction, experiment);
	}

	private async replyWithExperiment(
		interaction: Command.ChatInputInteraction,
		experiment: Experiment,
		notice?: string,
	) {
		const overrideCount = await this.container.experiments.countOverrides(
			experiment.id,
		);
		return interaction.reply(
			asReply(
				buildExperimentView({
					experiment,
					overrideCount,
					now: new Date(),
					list: FirstListPosition,
					notice,
				}),
			),
		);
	}

	private static readonly ClientOwners = envParseArray("CLIENT_OWNERS");
}

interface CreateOptions {
	name: string;
	category: (typeof ExperimentCategories)[number];
	"entity-type": string;
	description?: string;
	rollout?: number;
	"start-date"?: string;
	"end-date"?: string;
	"bot-id"?: string;
}

interface EditOptions {
	experiment: string;
	name?: string;
	description?: string;
	rollout?: number;
	enabled?: boolean;
	"end-date"?: string;
}

interface DeleteOptions {
	experiment: string;
	confirm: string;
}

interface OverrideOptions {
	experiment: string;
	action: "set" | "remove";
	"entity-type": string;
	"entity-id": string;
	bucket?: string;
	reason?: string;
}

interface ListOptions {
	category?: string;
	status?: ExperimentListStatus;
	"bot-id"?: string;
}

interface InfoOptions {
	experiment: string;
}

const Invalid = Symbol("invalid-date");

/// Returns `undefined` when absent, the `Invalid` sentinel when unparseable, or
/// the parsed `Date`.
function parseDate(input?: string): Date | typeof Invalid | undefined {
	if (isNullishOrEmpty(input)) return undefined;
	const date = new Date(input);
	return Number.isNaN(date.getTime()) ? Invalid : date;
}

/// Like `parseDate`, but also accepts the sentinels `none`/`clear`, returning
/// `null` so `edit` can remove a previously set date. Absent input still
/// returns `undefined`, which Prisma leaves unchanged.
function parseEditableDate(
	input?: string,
): Date | null | typeof Invalid | undefined {
	const normalized = input?.trim().toLowerCase();
	if (normalized === "none" || normalized === "clear") return null;
	return parseDate(input);
}

function normalizeOptional(value?: string): string | undefined {
	return isNullishOrEmpty(value) ? undefined : value;
}

function toEntityType(value: string): "GUILD" | "USER" | "BOTH" {
	if (value === "user") return "USER";
	if (value === "both") return "BOTH";
	return "GUILD";
}

function toBucketValue(value?: string): ExperimentBucket | null {
	switch (value) {
		case "eligible":
			return ExperimentBucket.Eligible;
		case "not-eligible":
			return ExperimentBucket.NotEligible;
		case "override":
			return ExperimentBucket.Override;
		default:
			return null;
	}
}

function getNameOption(required: boolean) {
	return () =>
		new SlashCommandStringOption()
			.setName("name")
			.setDescription("Human-readable display name")
			.setMaxLength(100)
			.setRequired(required);
}

function getDescriptionOption() {
	return () =>
		new SlashCommandStringOption()
			.setName("description")
			.setDescription("What this experiment tests")
			.setMaxLength(500);
}

function getCategoryOption() {
	return () =>
		new SlashCommandStringOption()
			.setName("category")
			.setDescription("Feature category")
			.setRequired(true)
			.addChoices(
				...ExperimentCategories.map((value) => ({ name: value, value })),
			);
}

function getCategoryFilterOption() {
	return () =>
		new SlashCommandStringOption()
			.setName("category")
			.setDescription("Filter by category")
			.addChoices(
				...ExperimentCategories.map((value) => ({ name: value, value })),
			);
}

function getEntityTypeOption(required: boolean) {
	return () =>
		new SlashCommandStringOption()
			.setName("entity-type")
			.setDescription("Whether this flag targets guilds, users, or both")
			.setRequired(required)
			.addChoices(
				{ name: "Guild", value: "guild" },
				{ name: "User", value: "user" },
				{ name: "Both", value: "both" },
			);
}

function getRolloutOption() {
	return () =>
		new SlashCommandIntegerOption()
			.setName("rollout")
			.setDescription("Rollout percentage (0-100)")
			.setMinValue(0)
			.setMaxValue(100);
}

function getDateOption(name: string, description: string, clearable = false) {
	return () =>
		new SlashCommandStringOption()
			.setName(name)
			.setDescription(
				clearable
					? `${description} (ISO 8601, or "none" to clear)`
					: `${description} (ISO 8601)`,
			);
}

function getBotIdOption() {
	return () =>
		new SlashCommandStringOption()
			.setName("bot-id")
			.setDescription("Scope to a specific bot; leave empty for global")
			.addChoices(...BotChoices);
}

function getExperimentOption() {
	return () =>
		new SlashCommandStringOption()
			.setName("experiment")
			.setDescription("The experiment key")
			.setRequired(true);
}
