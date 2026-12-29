import type { Scalars } from "@prisma/orm-postgres/components/runtime";
import type {
	CreateInput,
	MutationUpdateInput,
} from "@prisma/orm-postgres/orm-client";
import type { Contract, Models } from "../generated/prisma/contract.d.ts";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import contractJson from "../generated/prisma/contract.json" with { type: "json" };

export type Experiment = Scalars<Models.public_Experiment>;
export type ExperimentOverride = Scalars<Models.public_ExperimentOverride>;
export type ExperimentCreateInput = CreateInput<Contract, "Experiment">;
export type ExperimentUpdateInput = MutationUpdateInput<Contract, "Experiment">;

export type Database = ReturnType<typeof createDatabase>;

export function createDatabase(url: string) {
	return postgres({
		url,
		contract: contractFromJson<Contract>(contractJson),
	});
}
