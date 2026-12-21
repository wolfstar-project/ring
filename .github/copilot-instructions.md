# Core Requirements

- The end goal is stability, speed, and reliability.
- Ring is a private centralized management android for the WolfStar Network,
  built with TypeScript. It uses HTTP interactions via Discord's HTTP-based bot
  architecture (`@wolfstar/http-framework`) rather than a persistent WebSocket
  connection. It exposes internal REST API endpoints via `@wolfstar/plugin-api`
  for other bots in the network to query guild configuration.
- Always reference these instructions first and fall back to search or
  documentation queries only when you encounter unexpected information.

## Code Quality Requirements

- Follow standard TypeScript conventions and best practices with strict mode
- Use the `@wolfstar/http-framework` decorator pattern (`@RegisterCommand`,
  `@RegisterSubcommand`) for Discord slash commands
- Use clear, descriptive variable and function names
- Add comments only to explain complex logic or non-obvious implementations
- Keep functions focused and manageable (generally under 50 lines)
- Use error handling patterns consistently, preferring `@sapphire/result` for
  fallible operations
- Ensure strictly type-safe code, for example by always checking when accessing
  an array value by index
- Never cast things to `any`; use `@sapphire/utilities` helpers like `cast<T>()`
  when narrowing is needed
- Use `const enum` for internal-only enumerations (prefixed with
  `oxlint-disable-next-line no-restricted-syntax`)
- Use standard `enum` for values that cross module boundaries or are used in
  Prisma

## Naming Conventions

| Type             | Convention      | Example                             |
| ---------------- | --------------- | ----------------------------------- |
| Directories      | kebab-case      | `routes/`                           |
| TypeScript files | camelCase       | `config.ts`                         |
| Variables        | camelCase       | `guildId`, `mappings`               |
| Constants        | PascalCase enum | `Mappings.staryl`                   |
| Path constants   | PascalCase      | `PathRoot`, `PathSrc`               |
| Types/Interfaces | PascalCase      | `Guild`, `SetOptions`               |
| Classes          | PascalCase      | `UserCommand`                       |
| Enum members     | PascalCase      | `PermissionFlagsBits.Administrator` |
| Private methods  | `#`-prefixed    | `this.#validate()`                  |

## Import Conventions

- Use TypeScript path mapping aliases for internal imports: `#lib/*`,
  `#common/*`, `#types`
- Use `type` imports for type-only values: `import type { ... } from "..."`
- Group imports: type imports first, then internal aliases, then external
  packages
- Prefer importing from barrel files over deep paths

## Project Architecture

### Key Patterns

- **HTTP Framework**: Built on `@wolfstar/http-framework`, handling Discord
  interactions via HTTP endpoints instead of WebSocket gateway
- **Internal API**: `@wolfstar/plugin-api` REST endpoints (`src/routes/`) that
  serve guild configuration data to other bots in the WolfStar Network (Staryl,
  WolfStar), authenticated via bearer tokens. Routes are `Route` pieces
  auto-loaded from `src/routes/`. File location should mirror the path by
  convention (folder segments, `[param]` dynamic segments, a `.<method>`
  filename suffix), but plugin-api takes the actual path and HTTP method from
  the `route` and `methods` options passed to `super()`, not from the file name
  — omitting them means the route matches nothing and 404s. Authentication is
  enforced centrally by the `auth` `Middleware` piece
  (`src/middlewares/auth.ts`) for any route class decorated with
  `@Authenticated()` (`#lib/api/decorators`) — see "API Route Structure" below
- **Guild limits**: Canonical defaults, ranges, and bot mappings live in
  `src/lib/common/limits.ts` (`LimitDefinitions`, `Mappings`, `getMappings`)
- **Database**: PostgreSQL with Prisma ORM. Models use `@@map()` for snake_case
  table names, `@map()` for snake_case column names. Prisma `@default()` values
  must stay in sync with `LimitDefinitions`
- **i18n**: Multi-language support via `@wolfstar/plugin-i18next`, configured
  through the `i18n` option passed to the `Client` constructor in `src/main.ts`
  (`defaultLanguageDirectory`, `defaultName`, `defaultNS`, `defaultMissingKey`,
  `i18next`), with locale JSON files in `src/locales/`
- **Container Pattern**: Services (Prisma, the `@wolfstar/plugin-api` API
  server, the `@wolfstar/plugin-logger` Logger) are attached to `container` from
  `@sapphire/pieces` with corresponding type augmentations. Plugins are wired in
  automatically by `@wolfstar/http-framework`'s `@wolfstar/plugin-*/register`
  side-effect injection — only `@wolfstar/shared-http-pieces/register` needs an
  explicit import (in `src/lib/setup/all.ts`); don't add manual setup files for
  plugins like the logger. Domain managers follow the same attach-to-container
  shape explicitly: `ExperimentManager` (`src/lib/experiments/manager.ts`) is
  instantiated and assigned to `container.experiments` in
  `src/lib/setup/experiments.ts`, and is the only path commands, routes, and the
  resolver use to reach experiment data — don't call
  `container.prisma.experiment.*` directly outside it
- **Interaction Handlers**: Button and overflow-menu clicks from a command's
  Components v2 reply are routed to `InteractionHandler` pieces
  (`@wolfstar/http-framework`), auto-loaded from `src/interaction-handlers/`
  the same way commands load from `src/commands/` and routes from
  `src/routes/` (`container.stores.get("interaction-handlers")`). A handler's
  `run()` receives the decoded custom ID value, re-checks any permission the
  original command checked (the view may stay open after the allowed-user list
  changes), and re-renders the message in place with
  `interaction.deferUpdate()` then `deferred.update(...)` — it never sends a
  new message. Encode enough state in the custom ID (the list page/filters,
  the target entity's key, the action) to resolve the click without a lookup
  table; see `src/interaction-handlers/experiments.ts` with
  `src/lib/experiments/views.ts` (`decodeAction`, `asUpdate`) for the pattern.

### Directory Structure

- `src/main.ts` - Application entry point
- `src/routes/` - Internal REST API endpoints (guild config queries),
  auto-loaded as `@wolfstar/plugin-api` `Route` pieces
- `src/middlewares/` - Global request middlewares (e.g. auth), auto-loaded as
  `@wolfstar/plugin-api` `Middleware` pieces, run in ascending `position` order
  before route dispatch
- `src/commands/` - Discord slash commands using decorator pattern
- `src/interaction-handlers/` - `InteractionHandler` pieces that handle
  button/overflow-menu clicks from a command's Components v2 reply
- `src/lib/setup/` - Application initialization (Prisma, Redis, experiments);
  i18n is configured via the `i18n` option on the `Client` constructor in
  `src/main.ts` instead, and the logger (`container.logger`) is wired in
  automatically by plugin registration — neither has a setup file here
- `src/lib/common/` - Shared constants and guild limit definitions
- `src/lib/types/` - TypeScript type definitions and env augmentations
- `src/locales/` - Translation JSON files organized by locale
- `prisma/schema.prisma` - Database schema

### Command Structure

Commands use the decorator pattern from `@wolfstar/http-framework`:

```typescript
@RegisterCommand((builder) =>
	builder
		.setName("command-name")
		.setDescription("Description")
		.setDefaultMemberPermissions(PermissionFlagsBits.Administrator),
)
export class UserCommand extends Command {
	@RegisterSubcommand((builder) => builder.setName("sub").setDescription("..."))
	public async sub(
		interaction: Command.ChatInputInteraction,
		options: Options,
	) {
		// ...
	}
}
```

### API Route Structure

Routes are `Route` pieces loaded from `src/routes/`. File location should mirror
the registered path by convention: folder segments become path segments,
`[param]` folders become dynamic segments, `index` collapses into its parent,
and a `.<method>` filename suffix should match the HTTP method (e.g.
`src/routes/guilds/[id].get.ts` for `GET /guilds/[id]`) — but plugin-api does
**not** infer the path or method from the file name. Pass them explicitly as
`route` and `methods` in the options object:

```typescript
import { Authenticated } from "#lib/api/decorators";
import { HttpCodes } from "@wolfstar/http-framework";
import { Route, type ApiRequest, type ApiResponse } from "@wolfstar/plugin-api";

@Authenticated()
export class ExampleRoute extends Route {
	public constructor(context: Route.LoaderContext) {
		super(context, {
			name: "example-get",
			route: "/example",
			methods: ["GET"],
		});
	}

	public async run(request: ApiRequest, response: ApiResponse) {
		// `request.mappings` is populated by the `auth` middleware because
		// this route is decorated with `@Authenticated()`.
		response
			.status(HttpCodes.OK)
			.json({ success: true, mappings: request.mappings });
	}
}
```

`@Authenticated()` opts a route into the bearer-token check performed by the
`auth` `Middleware` piece (`src/middlewares/auth.ts`, position `30`), which runs
before any route's `run()` and writes 401/403 itself when the check fails —
routes don't need to check auth manually. Omit the decorator for public routes
(e.g. `src/routes/index.get.ts`).

Two non-obvious gotchas:

- **Every route needs an explicit unique `name`.** `@sapphire/pieces` keys its
  route store by filename alone (not full path), so two files named e.g.
  `index.get.ts` in different directories collide — the later-loaded one
  silently wins and the other's route never gets registered (no error, no
  warning, the endpoint just 405s). Pass `{ name: "<unique-slug>" }` in the
  constructor's `super()` call for every route file, as shown above.
- **Every route also needs explicit `route` and `methods`.** Without them the
  route loads but matches no request — every request to it 404s, with no error
  or warning at load time (see PR #130, where all ten existing routes were
  missing these and 404ed in production). Set `route` to the path the file's
  location implies and `methods` to the HTTP method(s) implied by its
  `.<method>` suffix.
- **Read query parameters with `readQuery()`, not `request.query.get()`.**
  `@wolfstar/plugin-api` hands `request.query` over as a plain object
  (`Record<string, string | string[]>`), not a method-bearing object, so
  `.get()` throws. Use `readQuery(request, name)` from `#lib/api/query`, which
  returns the parameter's first value or `null` (see the
  `src/routes/experiments/` routes for examples).

## Development Commands

```bash
pnpm install              # Install dependencies
pnpm build                # Build via Stars CLI (stars build), config in stars.config.ts
pnpm start                # Start the application
pnpm dev                  # stars dev — build + start, watches for changes
pnpm watch                # Alias for `pnpm dev`
pnpm i18n:generate        # Regenerate i18n types (stars codegen)
pnpm stars:info           # Print Stars CLI environment/config info
pnpm exec stars prepare   # Generate the .stars/ TypeScript config; required before
                          # prisma:generate on a clean/--ignore-scripts install (see CI)
pnpm lint                 # Check lint and formatting (oxlint + oxfmt)
pnpm lint:fix             # Auto-fix lint and formatting issues
pnpm prisma:generate      # Regenerate Prisma client after schema changes
pnpm clean                # Remove build artifacts
```

## Pre-commit Checklist

Before committing changes, always run:

1. `pnpm build` - Must build successfully
2. `pnpm lint:fix` - Fix any errors, warnings are acceptable
3. `pnpm prisma:generate` - Must be run if the schema changed

Commit messages must follow Conventional Commits: `<type>(<scope>): <subject>`

Types: `feat`, `fix`, `refactor`, `test`, `chore`, `docs`, `style`, `perf`,
`ci`, `build`

PR titles follow the same format, with a lowercase subject. CI
(`semantic-pull-requests.yml`) lints the title and posts a sticky comment
explaining the fix when it doesn't match; the comment is removed once the title
is valid.

## Key Dependencies

- `@wolfstar/http-framework` - Discord HTTP interaction framework
- `@wolfstar/plugin-api` - Standalone REST API server plugin (`Route`/
  `Middleware` pieces) for `@wolfstar/http-framework`
- `@wolfstar/plugin-i18next` - Internationalization plugin for the HTTP
  framework (replaces the old `@wolfstar/http-framework-i18n` /
  `@wolfstar/logger` split)
- `@wolfstar/plugin-logger` - Logger plugin, attaches `container.logger`
- `@wolfstar/shared-http-pieces` - Shared command registration and Sentry
  integration
- `@wolfstar/cli` (dev) - Stars CLI; provides the `stars build` / `stars dev` /
  `stars codegen` commands, configured via `stars.config.ts`
- `@sapphire/result` - Rust-like Result type for error handling
- `@sapphire/utilities` - General utilities (`cast`, `isNullish`,
  `isNullishOrEmpty`)
- `@wolfstar/experiments` - Shared experiment hashing and resolution rules
  (rollout buckets, overrides, resolution order), so Ring and its consumers
  (WolfStar, WolfStar.rocks, Staryl) can't drift apart; `ExperimentManager`
  resolves through its `resolveDefinition()`
- `@discordjs/builders` - Discord slash command option builders
- `@prisma/client` - Database ORM

## Troubleshooting

- **Build issues:** Run `pnpm clean` then `pnpm build`
- **`prisma:generate` fails with
  `File './.stars/tsconfig.app.json' not found`:** `tsconfig.base.json` extends
  the Stars-generated `.stars/tsconfig.app.json`, which a normal `pnpm install`
  creates as a side effect but a `--ignore-scripts` install does not. Run
  `pnpm exec stars prepare` first (CI does this before `pnpm prisma:generate` in
  `continuous-integration.yml`, and the Dockerfile's builder stage does the same
  before its own `prisma:generate`/`build`)
- **Prisma types stale:** Run `pnpm prisma:generate` after schema changes
- **Command not appearing:** Commands auto-register on startup via
  `@wolfstar/shared-http-pieces`; check Discord developer portal
- **API auth failing:** Verify bearer tokens in `.env` match
  `INTERNAL_API_STARYL_TOKEN` and `INTERNAL_API_WOLFSTAR_TOKEN`
- **Staryl limit mismatch:** Ensure `LimitDefinitions` in Ring matches
  `RingLimits` / `DefaultLimits` in Staryl's `src/lib/utilities/ring.ts`

**When in doubt:** Copy existing patterns from similar files (e.g.,
`src/commands/`, `src/routes/`) before inventing new ones.
