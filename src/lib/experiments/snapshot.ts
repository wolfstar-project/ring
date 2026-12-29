import type { Experiment, ExperimentOverride } from "#lib/database";
import type {
	ExperimentDefinition,
	ExperimentSnapshot,
} from "@wolfstar/experiments";
import { createHash } from "node:crypto";
import { and, or } from "@prisma/orm-postgres/orm-client";
import { container } from "@sapphire/pieces";
import { isNullishOrEmpty } from "@sapphire/utilities";
import { ExperimentBucket } from "@wolfstar/experiments";

type ExperimentWithOverrides = Experiment & {
	overrides: Pick<ExperimentOverride, "entityId" | "entityType" | "bucket">[];
};

/// Converts a stored experiment and its overrides into the shape the consumers
/// resolve against. An override that targets both kinds of entity cannot exist
/// (the column only holds `GUILD` or `USER`), so a row of any other value is
/// dropped rather than guessed.
export function toDefinition(
	experiment: ExperimentWithOverrides,
): ExperimentDefinition {
	return {
		id: experiment.id,
		entityType: experiment.entityType,
		enabled: experiment.enabled,
		rollout: experiment.rollout,
		startDate: experiment.startDate?.toISOString() ?? null,
		endDate: experiment.endDate?.toISOString() ?? null,
		botId: experiment.botId,
		overrides: experiment.overrides.flatMap((override) =>
			override.entityType === "BOTH"
				? []
				: [
						{
							entityType: override.entityType,
							entityId: override.entityId,
							bucket: toBucket(override.bucket),
						},
					],
		),
	};
}

/// A stored number that is no known bucket is not eligible, so a corrupt row
/// can never turn a feature on.
function toBucket(value: number): ExperimentBucket {
	return value === ExperimentBucket.Eligible ||
		value === ExperimentBucket.Override
		? value
		: ExperimentBucket.NotEligible;
}

/// Builds what `GET /experiments/snapshot` answers for a consumer: the
/// experiments that are enabled and not past their end, with their overrides.
///
/// Experiments that have not started are included, since a consumer resolves
/// the window itself and a clock that runs a little ahead must not hide a
/// start. With a `botId` only global experiments and that bot's are sent.
export async function buildSnapshot(
	botId: string | null,
): Promise<ExperimentSnapshot> {
	const now = new Date();
	const experiments = await container.prisma.orm.public.Experiment.where((e) =>
		and(
			e.enabled.eq(true),
			or(e.endDate.isNull(), e.endDate.gte(now)),
			botId === null
				? e.botId.isNull()
				: or(e.botId.eq(botId), e.botId.isNull()),
		),
	)
		.include("overrides", (overrides) =>
			overrides
				.select("entityId", "entityType", "bucket")
				.orderBy([(o) => o.entityType.asc(), (o) => o.entityId.asc()]),
		)
		.orderBy((e) => e.id.asc())
		.all();

	return {
		version: 1,
		generatedAt: now.toISOString(),
		experiments: experiments.map(toDefinition),
	};
}

/// Whether an `If-None-Match` header names `etag`: a list of tags, a weak
/// (`W/`) tag, which a `304` may match, or `*`.
export function matchesEtag(header: string | undefined, etag: string): boolean {
	if (isNullishOrEmpty(header)) return false;
	return header
		.split(",")
		.map((candidate) => candidate.trim().replace(/^W\//, ""))
		.some((candidate) => candidate === "*" || candidate === etag);
}

/// A strong validator for a snapshot body. `generatedAt` is left out of it, so
/// the tag only changes when an experiment or an override does, and a consumer
/// that polls every minute gets a `304` in between.
export function snapshotEtag(snapshot: ExperimentSnapshot): string {
	const { experiments } = snapshot;
	const hash = createHash("sha256")
		.update(JSON.stringify(experiments))
		.digest("base64url");
	return `"${hash}"`;
}
