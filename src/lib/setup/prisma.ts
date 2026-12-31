import type { Database } from "#lib/database";
import { db } from "#lib/database/client";
import { container } from "@wolfstar/http-framework";

container.prisma = db;

declare module "@sapphire/pieces" {
	interface Container {
		prisma: Database;
	}
}
