import type {
	Experiment,
	ExperimentCreateInput,
	ExperimentOverride,
	ExperimentUpdateInput,
} from "#lib/database";
import type { ListPredicate } from "./listing";
import type { ResolveEntityType, ResolveOptions, ResolveResult } from "./types";
import { and, or } from "@prisma/orm-postgres/orm-client";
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
	where?: ListPredicate;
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
	public create(data: ExperimentCreateInput): Promise<Experiment> {
		return container.prisma.orm.public.Experiment.create(data);
	}

	/// Applies a partial update to an existing experiment.
	public async update(
		id: string,
		data: ExperimentUpdateInput,
	): Promise<Experiment> {
		const experiment = await container.prisma.orm.public.Experiment.where({
			id,
		}).updateFirst(data);
		if (!experiment) throw new Error(`Experiment ${id} does not exist`);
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
		const now = new Date();
		const expired = await container.prisma.orm.public.Experiment.where((e) =>
			and(e.enabled.eq(true), e.endDate.lt(now)),
		)
			.select("id")
			.all();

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
		const experiment = await container.prisma.orm.public.Experiment.where({
			id,
		}).deleteFirst();
		if (!experiment) throw new Error(`Experiment ${id} does not exist`);
		await invalidateExperimentCache(id);
		return experiment;
	}

	/// Fetches a single experiment by key, or `null` when absent.
	public findById(id: string): Promise<Experiment | null> {
		return container.prisma.orm.public.Experiment.where({ id }).first();
	}

	/// Counts experiments matching the given filter.
	public async count(where?: ListPredicate): Promise<number> {
		const experiments = container.prisma.orm.public.Experiment;
		const { total } = await (
			where ? experiments.where(where) : experiments
		).aggregate((aggregate) => ({ total: aggregate.count() }));
		return total;
	}

	/// Lists experiments newest-first, honouring optional pagination.
	public async list(
		options: ListExperimentsOptions = {},
	): Promise<Experiment[]> {
		const { where, skip, take } = options;
		const experiments = container.prisma.orm.public.Experiment;
		let query = (where ? experiments.where(where) : experiments).orderBy((e) =>
			e.createdAt.desc(),
		);
		if (skip !== undefined) query = query.offset(skip);
		if (take !== undefined) query = query.limit(take);
		return query.all();
	}

	/// Counts the manual overrides attached to an experiment.
	public async countOverrides(experimentId: string): Promise<number> {
		const { total } =
			await container.prisma.orm.public.ExperimentOverride.where({
				experimentId,
			}).aggregate((aggregate) => ({ total: aggregate.count() }));
		return total;
	}

	/// Creates or updates a manual override for a guild or user.
	public async setOverride(
		options: SetOverrideOptions,
	): Promise<ExperimentOverride> {
		const { experimentId, entityType, entityId, bucket, reason, createdBy } =
			options;
		const override =
			await container.prisma.orm.public.ExperimentOverride.upsert({
				create: {
					experimentId,
					entityType,
					entityId,
					bucket,
					reason: reason ?? null,
					createdBy,
				},
				update: { bucket, reason: reason ?? null, createdBy },
				conflictOn: ["experimentId", "entityType", "entityId"] as never,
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
		const count = await container.prisma.orm.public.ExperimentOverride.where({
			experimentId,
			entityType,
			entityId,
		}).deleteAndCount();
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
		const experiment = await container.prisma.orm.public.Experiment.where((e) =>
			and(
				e.id.eq(experimentKey),
				botId === null
					? e.botId.isNull()
					: or(e.botId.eq(botId), e.botId.isNull()),
			),
		)
			.include("overrides", (overrides) =>
				overrides
					.where({ entityType: kind, entityId })
					.select("entityId", "entityType", "bucket"),
			)
			.first();

		if (!experiment) {
			return { bucket: ExperimentBucket.NotEligible, source: "disabled" };
		}

		// The order of the checks (disabled, kind of entity, window, override,
		// hash) lives in `@wolfstar/experiments`, which the consumers share.
		return resolveDefinition(toDefinition(experiment), entityType, entityId);
	}
}
