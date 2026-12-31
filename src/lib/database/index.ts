import type {
	CreateInput,
	MutationUpdateInput,
} from "@prisma/orm-postgres/orm-client";
import type { Contract, Models } from "../../generated/prisma/contract.d.ts";
import type { createDatabase } from "./client";

/**
 * The client of the database. The instance is `db` of `#lib/database/client`, apart from this entry so that what only
 * needs the types does not load the runtime of Prisma.
 */
export type Database = ReturnType<typeof createDatabase>;

export type { Contract, Models };

export type Experiment = Omit<Models.public_Experiment, "overrides">;
export type ExperimentOverride = Omit<
	Models.public_ExperimentOverride,
	"experiment"
>;
export type ExperimentCreateInput = CreateInput<Contract, "Experiment">;
export type ExperimentUpdateInput = MutationUpdateInput<Contract, "Experiment">;
