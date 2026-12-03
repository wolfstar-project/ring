import type { Experiment, ExperimentOverride, Prisma } from "#generated/prisma";
import type { ResolveEntityType, ResolveOptions, ResolveResult } from "./types";
import { container } from "@sapphire/pieces";
import { resolveDefinition } from "@wolfstar/experiments";
import {
	getCachedResolve,
	invalidateExperimentCache,
	setCachedResolve,
} from "./cache";
import { toDefinition } from "./snapshot";
import { ExperimentBucket } from "./types";

/// Whether an override row targets a guild or a user, mirroring the Prisma enum.
export type ExperimentEntityType = "GUILD" | "USER";

export interface ListExperimentsOptions {
	where?: Prisma.ExperimentWhereInput;
	skip?: number;
	take?: number;
}

export interface SetOverrideOptions {
	experimentId: string;
	entityType: ExperimentEntityType;
	entityId: string;
	bucket: ExperimentBucket;
	reason?: string | null;
	createdBy: string;
}

/// Central data-access and resolution gateway for feature-flag experiments.
///
/// All experiment persistence flows through this manager so commands, routes,
/// and the resolver never touch `container.prisma` directly. The instance is
/// attached to the container as `container.experiments` (see
/// `src/lib/setup/experiments.ts`).
export class ExperimentManager {
	/// Persists a brand-new experiment row.
	public create(data: Prisma.ExperimentCreateInput): Promise<Experiment> {
		return container.prisma.experiment.create({ data });
	}

	/// Applies a partial update to an existing experiment.
	public async update(
		id: string,
		data: Prisma.ExperimentUpdateInput,
	): Promise<Experiment> {
		const experiment = await container.prisma.experiment.update({
			where: { id },
			data,
		});
		await invalidateExperimentCache(id);
		return experiment;
	}

	/// Disables every experiment whose scheduling window has closed.
	///
	/// Finds experiments that are still `enabled` but whose `endDate` has
	/// already passed and flips them to `enabled: false` via `update()`, so the
	/// resolve cache is invalidated through the existing mutation path. Each row
	/// is processed independently: a failed update is logged and skipped so one
	/// bad row never blocks the rest. Returns the count and ids actually
	/// disabled for the caller to log.
	public async disableExpired(): Promise<{
		disabledCount: number;
		ids: string[];
	}> {
		const expired = await container.prisma.experiment.findMany({
			where: { enabled: true, endDate: { lt: new Date() } },
			select: { id: true },
		});

		const ids: string[] = [];
		for (const { id } of expired) {
			try {
				// oxlint-disable-next-line no-await-in-loop
				await this.update(id, { enabled: false });
				ids.push(id);
			} catch (error) {
				container.logger.error(
					`[experiments] failed to disable expired experiment ${id}`,
					error,
				);
			}
		}

		return { disabledCount: ids.length, ids };
	}

	/// Permanently deletes an experiment (overrides cascade via the schema).
	public async delete(id: string): Promise<Experiment> {
		const experiment = await container.prisma.experiment.delete({
			where: { id },
		});
		await invalidateExperimentCache(id);
		return experiment;
	}

	/// Fetches a single experiment by key, or `null` when absent.
	public findById(id: string): Promise<Experiment | null> {
		return container.prisma.experiment.findUnique({ where: { id } });
	}

	/// Counts experiments matching the given filter.
	public count(where: Prisma.ExperimentWhereInput = {}): Promise<number> {
		return container.prisma.experiment.count({ where });
	}

	/// Lists experiments newest-first, honouring optional pagination.
	public list(options: ListExperimentsOptions = {}): Promise<Experiment[]> {
		const { where = {}, skip, take } = options;
		return container.prisma.experiment.findMany({
			where,
			orderBy: { createdAt: "desc" },
			skip,
			take,
		});
	}

	/// Counts the manual overrides attached to an experiment.
	public countOverrides(experimentId: string): Promise<number> {
		return container.prisma.experimentOverride.count({
			where: { experimentId },
		});
	}

	/// Creates or updates a manual override for a guild or user.
	public async setOverride(
		options: SetOverrideOptions,
	): Promise<ExperimentOverride> {
		const { experimentId, entityType, entityId, bucket, reason, createdBy } =
			options;
		const override = await container.prisma.experimentOverride.upsert({
			where: {
				experimentId_entityType_entityId: {
					experimentId,
					entityType,
					entityId,
				},
			},
			create: {
				experimentId,
				entityType,
				entityId,
				bucket,
				reason: reason ?? null,
				createdBy,
			},
			update: { bucket, reason: reason ?? null, createdBy },
		});
		await invalidateExperimentCache(experimentId);
		return override;
	}

	/// Removes any matching override, returning how many rows were deleted.
	public async removeOverride(
		experimentId: string,
		entityType: ExperimentEntityType,
		entityId: string,
	): Promise<number> {
		const { count } = await container.prisma.experimentOverride.deleteMany({
			where: { experimentId, entityType, entityId },
		});
		await invalidateExperimentCache(experimentId);
		return count;
	}

	/// Resolves the bucket for an entity in an experiment.
	///
	/// Resolution order (see the Experiment Resolution Flow diagram):
	/// `disabled → expired → override → hash`.
	public async resolve(
		experimentKey: string,
		entityType: ResolveEntityType,
		entityId: string,
		options: ResolveOptions = {},
	): Promise<ResolveResult> {
		const botId = options.botId ?? null;

		// Step 0 — cache lookup. A hit short-circuits the database round-trips;
		// a miss (including any Redis failure) falls through to live resolution.
		const cached = await getCachedResolve(
			experimentKey,
			entityType,
			entityId,
			botId,
		);
		if (cached !== null) return cached;

		const result = await this.#resolveUncached(
			experimentKey,
			entityType,
			entityId,
			botId,
		);

		// Cache every outcome (disabled/expired included); the short TTL plus
		// explicit mutation cache-busting keep stale reads bounded.
		await setCachedResolve(experimentKey, entityType, entityId, botId, result);
		return result;
	}

	/// Performs the live database resolution without consulting the cache.
	async #resolveUncached(
		experimentKey: string,
		entityType: ResolveEntityType,
		entityId: string,
		botId: string | null,
	): Promise<ResolveResult> {
		// The key is the primary key, so at most one row matches; the `botId` guard
		// ensures a bot-scoped flag does not leak to other bots, while global
		// flags (`botId: null`) apply everywhere. Only the override of this entity
		// is loaded.
		const kind = entityType === "guild" ? "GUILD" : "USER";
		const experiment = await container.prisma.experiment.findFirst({
			where: { id: experimentKey, OR: [{ botId }, { botId: null }] },
			include: {
				overrides: {
					where: { entityType: kind, entityId },
					select: { entityId: true, entityType: true, bucket: true },
				},
			},
		});

		if (!experiment) {
			return { bucket: ExperimentBucket.NotEligible, source: "disabled" };
		}

		// The order of the checks (disabled, kind of entity, window, override,
		// hash) lives in `@wolfstar/experiments`, which the consumers share.
		return resolveDefinition(toDefinition(experiment), entityType, entityId);
	}
}
