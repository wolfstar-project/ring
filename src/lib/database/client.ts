import type { Contract } from "../../generated/prisma/contract.d.ts";
import postgres from "@prisma/orm-postgres/runtime";
import { contractFromJson } from "@prisma/orm-postgres/static";
import contractJson from "../../generated/prisma/contract.json" with { type: "json" };

export function createDatabase(url: string) {
	return postgres({
		url,
		contract: contractFromJson<Contract>(contractJson),
	});
}

/** The client of the database of `DATABASE_URL`, made when this entry is first imported. */
export const db = createDatabase(`${process.env.DATABASE_URL}`);
