import alias from "@rollup/plugin-alias";
import { defineConfig } from "@wolfstar/http-framework/config";
import { aliasEntries } from "./scripts/aliases.ts";

export default defineConfig({
	// Since v5 these plugins no longer register themselves on import.
	modules: ["@wolfstar/plugin-api/module", "@wolfstar/plugin-i18next/module"],
	tsdown: {
		plugins: [alias({ entries: aliasEntries })],
		copy: [{ from: "src/locales", to: "dist" }],
	},
});
