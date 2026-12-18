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

/// The filters of `/experiments list`, carried in the pagination buttons so the
/// next page keeps them.
export interface ExperimentListFilters {
	category: string | null;
	status: ExperimentListStatus | null;
	botId: string | null;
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
	filters: ExperimentListFilters,
	requestedPage: number,
	now: Date,
): Promise<ExperimentListPage> {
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
