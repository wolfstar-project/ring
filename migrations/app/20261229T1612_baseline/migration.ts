#!/usr/bin/env -S node
import type { Contract as End } from "../../snapshots/63116deee460f752488652a8da16a61df3f419f68d35caefdf6d1e6df27e18db/contract";
import {
	Migration,
	MigrationCLI,
	col,
	fn,
	lit,
	primaryKey,
	sql,
} from "@prisma/orm-postgres/migration";
import endContract from "../../snapshots/63116deee460f752488652a8da16a61df3f419f68d35caefdf6d1e6df27e18db/contract.json" with { type: "json" };

export default class M extends Migration<never, End> {
	override readonly endContractJson = endContract;

	override get operations() {
		return [
			this.createSchema({ schema: "public" }),
			this.createNativeEnumType({
				schema: "public",
				typeName: "experiment_entity_type",
				members: ["GUILD", "USER", "BOTH"],
			}),
			this.createTable({
				schema: "public",
				table: "experiment",
				columns: [
					col("bot_id", "text", { codecRef: { codecId: "pg/text@1" } }),
					col("category", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("created_at", "timestamp(3)", {
						notNull: true,
						default: fn(sql`now()`),
						codecRef: {
							codecId: "pg/timestamp-date@1",
							typeParams: { precision: 3 },
						},
					}),
					col("created_by", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("description", "text", { codecRef: { codecId: "pg/text@1" } }),
					col("enabled", "bool", {
						notNull: true,
						default: lit(false),
						codecRef: { codecId: "pg/bool@1" },
					}),
					col("end_date", "timestamp(3)", {
						codecRef: {
							codecId: "pg/timestamp-date@1",
							typeParams: { precision: 3 },
						},
					}),
					col("entity_type", '"experiment_entity_type"', {
						notNull: true,
						default: lit("GUILD"),
						codecRef: {
							codecId: "pg/enum@1",
							typeParams: { typeName: "experiment_entity_type" },
						},
					}),
					col("id", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("name", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("rollout", "int2", {
						notNull: true,
						default: lit(0),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("start_date", "timestamp(3)", {
						codecRef: {
							codecId: "pg/timestamp-date@1",
							typeParams: { precision: 3 },
						},
					}),
					col("updated_at", "timestamp(3)", {
						notNull: true,
						codecRef: {
							codecId: "pg/timestamp-date@1",
							typeParams: { precision: 3 },
						},
					}),
				],
				constraints: [primaryKey(["id"])],
			}),
			this.createTable({
				schema: "public",
				table: "experiment_override",
				columns: [
					col("bucket", "int2", {
						notNull: true,
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("created_at", "timestamp(3)", {
						notNull: true,
						default: fn(sql`now()`),
						codecRef: {
							codecId: "pg/timestamp-date@1",
							typeParams: { precision: 3 },
						},
					}),
					col("created_by", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("entity_id", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("entity_type", '"experiment_entity_type"', {
						notNull: true,
						codecRef: {
							codecId: "pg/enum@1",
							typeParams: { typeName: "experiment_entity_type" },
						},
					}),
					col("experiment_id", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("id", "text", {
						notNull: true,
						codecRef: { codecId: "pg/text@1" },
					}),
					col("reason", "text", { codecRef: { codecId: "pg/text@1" } }),
				],
				constraints: [primaryKey(["id"])],
			}),
			this.createTable({
				schema: "public",
				table: "guild",
				columns: [
					col("id", "int8", {
						notNull: true,
						codecRef: { codecId: "pg/int8@1" },
					}),
					col("maximum_allowed_invite_codes", "int2", {
						notNull: true,
						default: lit(25),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_allowed_links", "int2", {
						notNull: true,
						default: lit(25),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_filtered_reactions", "int2", {
						notNull: true,
						default: lit(50),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_filtered_words", "int2", {
						notNull: true,
						default: lit(50),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_reddit_subscriptions", "int2", {
						notNull: true,
						default: lit(30),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_twitch_subscriptions", "int2", {
						notNull: true,
						default: lit(15),
						codecRef: { codecId: "pg/int2@1" },
					}),
					col("maximum_youtube_subscriptions", "int2", {
						notNull: true,
						default: lit(10),
						codecRef: { codecId: "pg/int2@1" },
					}),
				],
				constraints: [primaryKey(["id"])],
			}),
			this.createIndex({
				schema: "public",
				table: "experiment",
				index: "experiment_bot_id_idx",
				columns: ["bot_id"],
			}),
			this.createIndex({
				schema: "public",
				table: "experiment",
				index: "experiment_category_idx",
				columns: ["category"],
			}),
			this.createIndex({
				schema: "public",
				table: "experiment",
				index: "experiment_enabled_idx",
				columns: ["enabled"],
			}),
			this.createIndex({
				schema: "public",
				table: "experiment_override",
				index: "experiment_override_entity_id_idx",
				columns: ["entity_id"],
			}),
			this.createIndex({
				schema: "public",
				table: "experiment_override",
				index: "experiment_override_experiment_id_entity_type_entity_id_key",
				columns: ["experiment_id", "entity_type", "entity_id"],
				extras: { unique: true },
			}),
			this.addForeignKey({
				schema: "public",
				table: "experiment_override",
				foreignKey: {
					name: "experiment_override_experiment_id_fkey",
					columns: ["experiment_id"],
					references: {
						schema: "public",
						table: "experiment",
						columns: ["id"],
					},
					onDelete: "cascade",
					onUpdate: "cascade",
				},
			}),
		];
	}
}

MigrationCLI.run(import.meta.url, M);
