// oxlint-disable no-underscore-dangle -- `_tag` is the discriminant of tagged unions.
// oxlint-disable unicorn/number-literal-case -- oxfmt lowercases hex literals.
import type { Experiment } from "#generated/prisma";
import type {
	APIActionRowComponent,
	APIButtonComponent,
	APIComponentInContainer,
	APIContainerComponent,
	APIMenuActionItemComponent,
	APIOverflowMenuComponent,
	APIOverflowMenuGroup,
	APISectionComponent,
	APISeparatorComponent,
	APITextDisplayComponent,
} from "discord-api-types/v10";
import type { ExperimentListPage } from "./listing";
import { isNullishOrEmpty } from "@sapphire/utilities";
import {
	ButtonStyle,
	ComponentType,
	MenuActionItemStyle,
	MessageFlags,
	SeparatorSpacingSize,
} from "discord-api-types/v10";
import { toRollout } from "./normalize";

/// The interaction handler piece name; it is the first segment of every
/// custom ID below (see `src/interaction-handlers/experiments.ts`).
export const ExperimentsHandlerName = "experiments";

export const BotChoices = [
	{ name: "WolfStar", value: "854714837388755004" },
	{ name: "WolfStar (Beta)", value: "1288560050184650802" },
	{ name: "Staryl", value: "1489991104672567386" },
] as const;

/// Rollout percentages offered in the overflow menu of an experiment.
export const RolloutPresets = [0, 10, 25, 50, 100] as const;

const MaximumCustomIdLength = 100;

/// A custom ID encodes `<handler>.<action>.<arguments...>`. The default
/// `StringIdParser` splits on `.`, so no argument may contain a dot.
/// Experiment keys are slugified, so they never do.
export type ExperimentsAction =
	| { _tag: "view"; key: string }
	| { _tag: "toggle"; key: string }
	| { _tag: "rollout"; key: string; percent: number }
	| { _tag: "confirm-delete"; key: string }
	| { _tag: "delete"; key: string }
	| {
			_tag: "page";
			page: number;
			category: string | null;
			status: string | null;
			botId: string | null;
	  };

export function encodeAction(action: ExperimentsAction): string {
	const segments: (string | number | null)[] = [
		ExperimentsHandlerName,
		action._tag,
	];
	switch (action._tag) {
		case "rollout":
			segments.push(action.key, action.percent);
			break;
		case "page":
			segments.push(action.page, action.category, action.status, action.botId);
			break;
		default:
			segments.push(action.key);
			break;
	}
	return segments.map((segment) => segment ?? "").join(".");
}

/// Parses the content segments that `StringIdParser` produced after the
/// handler name. Returns `null` for anything this handler did not encode.
export function decodeAction(content: unknown): ExperimentsAction | null {
	if (!Array.isArray(content)) return null;
	const [tag, ...rest] = content as (string | null)[];
	switch (tag) {
		case "view":
		case "toggle":
		case "confirm-delete":
		case "delete": {
			const [key] = rest;
			return isNullishOrEmpty(key) ? null : { _tag: tag, key };
		}
		case "rollout": {
			const [key, percent] = rest;
			const parsed = Number(percent);
			if (isNullishOrEmpty(key)) return null;
			if (!(RolloutPresets as readonly number[]).includes(parsed)) return null;
			return { _tag: "rollout", key, percent: parsed };
		}
		case "page": {
			const [page, category = null, status = null, botId = null] = rest;
			const parsed = Number(page);
			if (!Number.isSafeInteger(parsed) || parsed < 1) return null;
			return { _tag: "page", page: parsed, category, status, botId };
		}
		default:
			return null;
	}
}

export type ExperimentState = "active" | "scheduled" | "expired" | "disabled";

export function getExperimentState(
	experiment: Experiment,
	now: Date,
): ExperimentState {
	if (!experiment.enabled) return "disabled";
	if (experiment.endDate && experiment.endDate < now) return "expired";
	if (experiment.startDate && experiment.startDate > now) return "scheduled";
	return "active";
}

const StateLabels: Record<ExperimentState, string> = {
	active: "🟢 Active",
	scheduled: "🕒 Scheduled",
	expired: "⌛ Expired",
	disabled: "⚪ Disabled",
};

const StateColors: Record<ExperimentState, number> = {
	active: 0x57f287,
	scheduled: 0x5865f2,
	expired: 0xfee75c,
	disabled: 0x747f8d,
};

const DangerColor = 0xed4245;
export const NeutralColor = 0x747f8d;
export const BrandColor = 0x5865f2;

/// The body every view shares. Callers add the flags for a reply or an update.
export interface ExperimentsView {
	components: [APIContainerComponent];
	allowed_mentions: { parse: [] };
}

export function asReply(view: ExperimentsView) {
	return {
		...view,
		flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2,
	};
}

export function asUpdate(view: ExperimentsView) {
	return { ...view, flags: MessageFlags.IsComponentsV2 };
}

export interface ExperimentViewOptions {
	experiment: Experiment;
	overrideCount: number;
	now: Date;
	notice?: string;
}

/// The detail card of one experiment, with every quick action in an overflow
/// menu next to the title.
export function buildExperimentView(
	options: ExperimentViewOptions,
): ExperimentsView {
	const { experiment, overrideCount, now, notice } = options;
	const state = getExperimentState(experiment, now);

	const title = [
		`## ${experiment.name}`,
		`\`${experiment.id}\``,
		isNullishOrEmpty(experiment.description)
			? null
			: `>>> ${experiment.description}`,
	]
		.filter((line) => line !== null)
		.join("\n");

	const details = [
		`**Status:** ${StateLabels[state]}`,
		`**Rollout:** ${formatRolloutPercent(experiment.rollout)} (${experiment.rollout}/10000)`,
		`**Category:** ${experiment.category}`,
		`**Entity type:** ${experiment.entityType.toLowerCase()}`,
		`**Bot scope:** ${formatBotScope(experiment.botId)}`,
		`**Starts:** ${formatDate(experiment.startDate)}`,
		`**Ends:** ${formatDate(experiment.endDate)}`,
		`**Overrides:** ${overrideCount}`,
	].join("\n");

	const menu = buildExperimentMenu(experiment);
	const components: APIComponentInContainer[] = [];
	if (notice) components.push(text(notice), separator(false));
	components.push(text(title), menu ? menuRow(menu) : text(LongKeyNote));
	components.push(separator(true), text(details));

	return container(StateColors[state], components);
}

/// The second step before a deletion. The Delete button is the only path to
/// the destructive action, so a misclick in the overflow menu is harmless.
export function buildDeleteConfirmView(
	experiment: Experiment,
	overrideCount: number,
): ExperimentsView {
	const overrides =
		overrideCount === 0
			? "It has no overrides."
			: `Its ${overrideCount} override${overrideCount === 1 ? "" : "s"} will be deleted too.`;

	return container(DangerColor, [
		text(
			[
				"## Delete this experiment?",
				`\`${experiment.id}\``,
				`${overrides} You cannot undo this.`,
			].join("\n"),
		),
		{
			type: ComponentType.ActionRow,
			components: [
				button(
					encodeAction({ _tag: "delete", key: experiment.id }),
					"Delete",
					ButtonStyle.Danger,
				),
				button(
					encodeAction({ _tag: "view", key: experiment.id }),
					"Cancel",
					ButtonStyle.Secondary,
				),
			],
		},
	]);
}

export function buildMessageView(
	message: string,
	color = DangerColor,
): ExperimentsView {
	return container(color, [text(message)]);
}

/// One page of `/experiments list`: each experiment's summary with a Details
/// button, its overflow menu below, then the pagination buttons.
export function buildListView(
	listPage: ExperimentListPage,
	now: Date,
): ExperimentsView {
	const { experiments, filters, page, totalPages, total } = listPage;

	const filterLabels = [
		filters.category ? `category: ${filters.category}` : null,
		filters.status ? `status: ${filters.status}` : null,
		filters.botId ? `bot: ${formatBotScope(filters.botId)}` : null,
	].filter((label) => label !== null);

	const header = [
		"## Experiments",
		`-# Page ${page}/${totalPages} · ${total} experiment${total === 1 ? "" : "s"}${
			filterLabels.length === 0 ? "" : ` · ${filterLabels.join(" · ")}`
		}`,
	].join("\n");

	const components: APIComponentInContainer[] = [text(header), separator(true)];

	if (experiments.length === 0) {
		components.push(text("No experiments matched those filters."));
	}

	for (const experiment of experiments) {
		const state = getExperimentState(experiment, now);
		const summary = [
			`**${experiment.name}** · ${StateLabels[state]}`,
			`\`${experiment.id}\``,
			`-# ${formatRolloutPercent(experiment.rollout)} rollout · ${formatBotScope(experiment.botId)} · ${experiment.entityType.toLowerCase()}`,
		].join("\n");

		components.push(detailsEntry(experiment.id, summary));
		const menu = buildListEntryMenu(experiment);
		if (menu) components.push(menuRow(menu));
	}

	const pageAction = (target: number) =>
		encodeAction({
			_tag: "page",
			page: target,
			category: filters.category,
			status: filters.status,
			botId: filters.botId,
		});

	components.push(separator(true), {
		type: ComponentType.ActionRow,
		components: [
			button(
				pageAction(page - 1),
				"◀ Previous",
				ButtonStyle.Secondary,
				page <= 1,
			),
			button(
				pageAction(page + 1),
				"Next ▶",
				ButtonStyle.Secondary,
				page >= totalPages,
			),
		],
	});

	return container(BrandColor, components);
}

/// Formats a 0-10000 rollout as an exact percentage (e.g. `0.5%`, `50%`),
/// avoiding the precision loss of rounding to whole percents.
export function formatRolloutPercent(rollout: number): string {
	return `${rollout / 100}%`;
}

const LongKeyNote =
	"-# This key is too long for quick actions. Use the `/experiments` subcommands instead.";

function buildExperimentMenu(
	experiment: Experiment,
): APIOverflowMenuComponent | null {
	const key = experiment.id;
	const groups: APIOverflowMenuGroup[] = [
		{
			label: "Status",
			components: [toggleItem(experiment)],
		},
		{
			label: "Rollout",
			components: RolloutPresets.map((percent) => ({
				type: ComponentType.MenuActionItem,
				custom_id: encodeAction({ _tag: "rollout", key, percent }),
				label: `Set to ${percent}%`,
				disabled: experiment.rollout === toRollout(percent),
			})),
		},
		{
			components: [
				{
					type: ComponentType.MenuActionItem,
					custom_id: encodeAction({ _tag: "view", key }),
					label: "Refresh",
					emoji: { name: "🔄" },
				},
			],
		},
		{
			label: "Danger zone",
			components: [deleteItem(key)],
		},
	];

	return overflowMenu(groups);
}

function buildListEntryMenu(
	experiment: Experiment,
): APIOverflowMenuComponent | null {
	return overflowMenu([
		{ components: [toggleItem(experiment)] },
		{ components: [deleteItem(experiment.id)] },
	]);
}

function toggleItem(experiment: Experiment): APIMenuActionItemComponent {
	return {
		type: ComponentType.MenuActionItem,
		custom_id: encodeAction({ _tag: "toggle", key: experiment.id }),
		label: experiment.enabled ? "Disable" : "Enable",
		description: experiment.enabled
			? "Stops serving this experiment"
			: "Starts serving this experiment",
		emoji: { name: experiment.enabled ? "⏸️" : "▶️" },
	};
}

function deleteItem(key: string): APIMenuActionItemComponent {
	return {
		type: ComponentType.MenuActionItem,
		custom_id: encodeAction({ _tag: "confirm-delete", key }),
		label: "Delete",
		description: "Asks for confirmation first",
		style: MenuActionItemStyle.Danger,
		emoji: { name: "🗑️" },
	};
}

/// Returns `null` when any custom ID exceeds Discord's limit, so the caller
/// renders the entry without quick actions instead of sending an invalid
/// payload.
function overflowMenu(
	groups: APIOverflowMenuGroup[],
): APIOverflowMenuComponent | null {
	const fits = groups.every((group) =>
		group.components.every(
			(item) =>
				!("custom_id" in item) ||
				item.custom_id.length <= MaximumCustomIdLength,
		),
	);
	return fits ? { type: ComponentType.OverflowMenu, groups } : null;
}

/// A list entry is a Section whose accessory is a Details button. Buttons
/// render on every client, so the detail view stays reachable when the
/// overflow menu does not render.
function detailsEntry(
	key: string,
	summary: string,
): APISectionComponent | APITextDisplayComponent {
	const customId = encodeAction({ _tag: "view", key });
	if (customId.length > MaximumCustomIdLength) return text(summary);
	return {
		type: ComponentType.Section,
		components: [text(summary)],
		accessory: button(customId, "Details", ButtonStyle.Primary),
	};
}

/// The overflow menu sits in its own Action Row, never as a Section accessory.
/// The menu is a preview component: a client that cannot render it drops the
/// whole Section, which hid the experiment data. In a row, only the menu is
/// lost and the text stays visible.
function menuRow(
	menu: APIOverflowMenuComponent,
): APIActionRowComponent<APIOverflowMenuComponent> {
	return { type: ComponentType.ActionRow, components: [menu] };
}

function formatBotScope(botId: string | null): string {
	if (botId === null) return "global";
	return BotChoices.find((bot) => bot.value === botId)?.name ?? botId;
}

function formatDate(date: Date | null): string {
	if (date === null) return "—";
	const seconds = Math.floor(date.getTime() / 1000);
	return `<t:${seconds}:f> (<t:${seconds}:R>)`;
}

function container(
	color: number,
	components: APIComponentInContainer[],
): ExperimentsView {
	return {
		components: [
			{ type: ComponentType.Container, accent_color: color, components },
		],
		allowed_mentions: { parse: [] },
	};
}

function text(content: string): APITextDisplayComponent {
	return { type: ComponentType.TextDisplay, content };
}

function separator(divider: boolean): APISeparatorComponent {
	return {
		type: ComponentType.Separator,
		divider,
		spacing: SeparatorSpacingSize.Small,
	};
}

function button(
	customId: string,
	label: string,
	style: ButtonStyle.Danger | ButtonStyle.Primary | ButtonStyle.Secondary,
	disabled = false,
): APIButtonComponent {
	return {
		type: ComponentType.Button,
		custom_id: customId,
		label,
		style,
		disabled,
	};
}
