# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Shopify Bundle App — an embedded Shopify admin app for creating and managing product bundles with discount pricing. Built on the official Shopify React Router template with SQLite/Prisma. Currently in Phase 1 (CRUD within Shopify Admin).

## Commands

```bash
npm run dev          # Start local dev (Shopify CLI tunnel + Vite HMR)
npm run build        # Production build via react-router build
npm run typecheck    # react-router typegen + tsc --noEmit
npm run lint         # ESLint
npm run setup        # prisma generate + prisma migrate deploy
npx prisma migrate dev --name <name>  # Create new migration
```

No test framework is configured yet.

## Architecture

- **Framework**: React Router v7 (file-based routing in `app/routes/`) with `@shopify/shopify-app-react-router`
- **UI**: Polaris Web Components (`s-page`, `s-section`, `s-text-field`, `s-switch`, `s-date-field`, etc.) — NOT Polaris React. TypeScript support via `@shopify/polaris-types` in tsconfig `types` array.
- **Database**: SQLite via Prisma with `@prisma/adapter-better-sqlite3`
- **Validation**: Zod schemas in `app/schemas/` shared between client-side and server-side validation
- **State**: Native `useState` + native `<form>` FormData. React Hook Form is NOT compatible with Polaris Web Components (Shadow DOM prevents ref binding).
- **Extensions**: The `extensions/` directory is a workspace for Shopify app extensions (theme, checkout, etc.)
- **MCP**: `@shopify/dev-mcp` is configured in `.mcp.json` — provides `search_docs_chunks`, `validate_component_codeblocks`, `learn_shopify_api` tools for verifying Polaris Web Component usage and Shopify API queries.

## Code Style

- 2 spaces indentation, UTF-8, trailing newline (see `.editorconfig`)
- Prettier for formatting (config in `.prettierignore`)
- ESLint with React, React Hooks, jsx-a11y plugins

## Key Patterns

### Polaris Web Components

- Page actions use **slots**: `<s-button slot="primary-action">`, `<s-button slot="secondary-actions">`, `<s-link slot="breadcrumb-actions">`
- `<form data-save-bar data-discard-confirmation>` auto-manages the Shopify contextual save bar
- `s-text` uses `color="subdued"` and `type="strong"` (not `tone` or `fontWeight`)
- Navigation uses `<s-link href="...">` inside `<s-app-nav>`

### Form Handling

- Text fields use native `name` attributes, collected via `new FormData(e.currentTarget)` on submit
- Controlled state (`useState`) only for fields needing real-time reactivity (discount, status, products)
- Related controlled fields grouped into a single state object (`BundleInfo`) to reduce state fragmentation
- Client-side Zod validates cross-field rules (percentage<=100, endDate>=startDate), server re-validates
- Actions return `{ success: true }` or `{ errors: Record<string, string> }` — never `redirect()`, so toast can show before programmatic navigation

### Route Conventions

- Every loader/action starts with `await authenticate.admin(request)` (required for embedded apps)
- `app.bundles._index.tsx` — List with search, pagination, delete modal
- `app.bundles.new.tsx` — Create (action returns `{ success: true, bundleId }`)
- `app.bundles.$id.tsx` — Edit (loader fetches, action updates via `$transaction`: deleteMany products then recreate)

### Prisma

Models: `Session` (Shopify auth), `Bundle`, `BundleProduct`. BundleProduct has `onDelete: Cascade`. Product updates use delete-all-then-recreate pattern inside a transaction.

## Gotchas

- Embedded app navigation must use `react-router` `Link`/`navigate` or `<s-link>` — never raw `<a>` tags
- The Shopify resource picker is accessed via `useAppBridge().resourcePicker()`, returns product/variant data
- `s-date-field` calendar popup can clip at large viewport widths (known web component issue)
- When using Shopify Admin GraphQL, authenticate first via `const { admin } = await authenticate.admin(request)` then call `admin.graphql()`
