# AGENTS.md — @powerplay/web

Next.js 15 web dashboard (App Router) with Tailwind CSS.

## Commands

```bash
pnpm --filter @powerplay/web dev      # Start dev server (localhost:3000)
pnpm --filter @powerplay/web build    # Production build
pnpm --filter @powerplay/web test     # Run 89+ tests
pnpm --filter @powerplay/web lint     # Lint (includes jsx-a11y accessibility rules)
```

## Structure

```
src/
├── app/
│   ├── layout.tsx          # Root layout with sidebar nav
│   ├── page.tsx            # Dashboard — team overview, agent grid, task stats
│   ├── error.tsx           # Error boundary
│   ├── global-error.tsx    # Layout-level error boundary
│   ├── globals.css         # Tailwind CSS entry
│   ├── agents/             # Agent list + detail pages
│   ├── approvals/          # Task approval queue (server actions)
│   ├── tasks/              # Kanban task board
│   ├── team/               # Team composition view
│   └── api/                # API routes (teams, tasks, chat)
├── components/
│   ├── chat-panel.tsx      # Agent chat (client component)
│   ├── nav.tsx             # Sidebar navigation
│   └── status-badge.tsx    # Color-coded status badge
└── lib/
    ├── auth.ts             # API authentication middleware (POWERPLAY_API_TOKEN)
    └── store.ts            # Singleton store instances (TeamStore, TaskStore, SessionStore)
```

## Key Patterns

- **Tailwind CSS** for all styling — no inline `style={}` objects
- **Server components** by default; `"use client"` only for interactive components (chat, forms)
- **Server actions** for mutations (approve/reject in approvals page)
- **Stores** from `@powerplay/core` are instantiated as singletons in `lib/store.ts`
- **Accessibility:** ESLint jsx-a11y enforced, use `aria-label` on icon-only elements, maintain heading hierarchy

## Testing

- Tests in `tests/api/` for API routes, `tests/lib/` for utilities, `tests/integration/` for integration tests
- Mock `@powerplay/core` store classes
- Integration tests in `tests/integration/` use in-memory Map-backed stores for realistic data flow
- Test request/response contracts for all API endpoints
