import {
	defineConfig as definePostgresConfig,
	postgres15,
	postgresDriver,
} from "@prisma/orm-postgres/config";
import { setup as envRun } from "@wolfstar/env-utilities";
import { definePrismaConfig } from "prisma/config";

envRun(new URL("./src/.env", import.meta.url));

export default definePrismaConfig({
	orm: definePostgresConfig({
		contract: {
			path: "src/contract.prisma",
			// The oldest PostgreSQL a deployed database runs:
			requiredCapabilities: [...postgres15, ...postgresDriver],
		},
		output: "src/generated/prisma",
		db: { connection: process.env["DATABASE_URL"] ?? "" },
	}),
});
