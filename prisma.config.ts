import { defineConfig } from "@prisma/orm-postgres/config";
import { setup as envRun } from "@wolfstar/env-utilities";
import { definePrismaConfig } from "prisma/config";

envRun(new URL("./src/.env", import.meta.url));

export default definePrismaConfig({
	orm: defineConfig({
		contract: "prisma/contract.prisma",
		output: "src/generated/prisma",
		db: { connection: process.env["DATABASE_URL"] ?? "" },
	}),
});
