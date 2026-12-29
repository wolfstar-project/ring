import type { Database } from "#lib/database";
import { createDatabase } from "#lib/database";
import { container } from "@wolfstar/http-framework";

container.prisma = createDatabase(`${process.env.DATABASE_URL}`);

declare module "@sapphire/pieces" {
	interface Container {
		prisma: Database;
	}
}
