import type { Experiment, Prisma } from "#generated/prisma";
import type { ExperimentManager } from "./manager";
import { isNullishOrEmpty } from "@sapphire/utilities";

export const ExperimentListStatuses = [
	"active",
	"disabled",
	"expired",
	"all",
] as const;

export type ExperimentListStatus = (typeof ExperimentListStatuses)[number];

export const ExperimentCategories = [
	"moderation",
	"leveling",
	"welcome",
	"logging",
	"custom",
] as const;

export const BotChoices = [
	{ name: "WolfStar", value: "854714837388755004" },
	{ name: "WolfStar (Beta)", value: "1288560050184650802" },
	{ name: "Staryl", value: "1489991104672567386" },
] as const;

/// The filters of `/experiments list`, carried in the buttons so the next page
/// and the Back button keep them.
export interface ExperimentListFilters {
	category: string | null;
	status: ExperimentListStatus | null;
	botId: string | null;
}

/// Where the user is in the list: the page and its filters. Every button of a
/// view carries it, so Back returns to the same page.
export interface ExperimentListPosition {
	page: number;
	filters: ExperimentListFilters;
}

export const FirstListPosition: ExperimentListPosition = {
	page: 1,
	filters: { category: null, status: null, botId: null },
};

/// Encodes a position as one custom ID segment, `<page>_<c>_<s>_<b>`. Each
/// filter is its index in the choice list, or empty when unset, so the
/// segment stays short next to an experiment key.
export function encodeListPosition(position: ExperimentListPosition): string {
	const { category, status, botId } = position.filters;
	return [
		position.page,
		indexOrEmpty(ExperimentCategories, category),
		indexOrEmpty(ExperimentListStatuses, status),
		indexOrEmpty(
			BotChoices.map((bot) => bot.value),
			botId,
		),
	].join("_");
}

/// Parses a segment from `encodeListPosition`. Anything unreadable falls back
/// to the first unfiltered page, so a stale button still opens the list.
export function decodeListPosition(
	segment: string | null | undefined,
): ExperimentListPosition {
	if (isNullishOrEmpty(segment)) return FirstListPosition;
	const [page, category, status, bot] = segment.split("_");
	const parsedPage = Number(page);
	return {
		page: Number.isSafeInteger(parsedPage) && parsedPage >= 1 ? parsedPage : 1,
		filters: {
			category: atIndex(ExperimentCategories, category),
			status: atIndex(ExperimentListStatuses, status),
			botId: atIndex(
				BotChoices.map((choice) => choice.value),
				bot,
			),
		},
	};
}

function indexOrEmpty(values: readonly string[], value: string | null) {
	const index = value === null ? -1 : values.indexOf(value);
	return index === -1 ? "" : index;
}

function atIndex<T extends string>(
	values: readonly T[],
	index: string | undefined,
): T | null {
	if (isNullishOrEmpty(index)) return null;
	return values[Number(index)] ?? null;
}

export interface ExperimentListPage {
	filters: ExperimentListFilters;
	experiments: Experiment[];
	page: number;
	totalPages: number;
	total: number;
}

/// Each list entry uses 7 components: a Section with its text and Details
/// button, plus an Action Row with the overflow menu and its 2 items. Discord
/// allows 40 components per message, so 4 entries leave room for the header
/// and the pagination row.
export const ExperimentsPerPage = 4;

export function isExperimentListStatus(
	value: unknown,
): value is ExperimentListStatus {
	return ExperimentListStatuses.includes(value as ExperimentListStatus);
}

export function buildListWhere(
	filters: ExperimentListFilters,
	now: Date,
): Prisma.ExperimentWhereInput {
	const where: Prisma.ExperimentWhereInput = {};
	if (!isNullishOrEmpty(filters.category)) where.category = filters.category;
	if (!isNullishOrEmpty(filters.botId)) where.botId = filters.botId;

	switch (filters.status) {
		case "disabled":
			where.enabled = false;
			break;
		case "expired":
			where.endDate = { lt: now };
			break;
		case "active":
			where.enabled = true;
			where.AND = [
				{ OR: [{ startDate: null }, { startDate: { lte: now } }] },
				{ OR: [{ endDate: null }, { endDate: { gte: now } }] },
			];
			break;
		default:
			break;
	}

	return where;
}

/// Loads one page of experiments. A page past the end is clamped to the last
/// page, so a stale "Next" button after a deletion still shows results.
export async function loadExperimentListPage(
	manager: ExperimentManager,
	position: ExperimentListPosition,
	now: Date,
): Promise<ExperimentListPage> {
	const { filters, page: requestedPage } = position;
	const where = buildListWhere(filters, now);
	const total = await manager.count(where);
	const totalPages = Math.max(1, Math.ceil(total / ExperimentsPerPage));
	const page = Math.min(Math.max(1, requestedPage), totalPages);
	const experiments = await manager.list({
		where,
		skip: (page - 1) * ExperimentsPerPage,
		take: ExperimentsPerPage,
	});

	return { filters, experiments, page, totalPages, total };
}
