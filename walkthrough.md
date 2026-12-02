# Security Summary

**Reviewed Files**: 9
**Issues Resolved**: 5

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Supabase Credentials | `src/standaloneHtmlTemplate.ts`, `server.ts` | 1, 9 | The Supabase project URL and publishable key were hardcoded as string literals in client and server source files and sent directly from the browser. | High | Fixed | Removed all hardcoded keys and URLs from source files, declared `SUPABASE_URL=` and `SUPABASE_ANON_KEY=` in `.env.example`, and routed all database requests through server-side `/api/todos` proxy routes reading `process.env`. |
| Unauthenticated OAuth Handoff Routes | `server.ts` | 38 | Leftover `/api/auth/handoff/*` and `/auth/callback` routes accepted arbitrary session payloads without origin verification or rate limiting and used wildcard `postMessage('*', ...)`. | High | Fixed | Removed the unused OAuth handoff and callback routes completely and eliminated client `localStorage` session/task storage. |
| Missing Input & UUID Validation | `src/App.tsx`, `server.ts` | 212 | Task IDs and body fields (`title`, `category`, `priority`, `is_completed`) were forwarded to PostgREST queries without UUID format checks or server-side schema/length validation. | High | Fixed | Added strict UUID regular-expression validation (`UUID_REGEX`), control-character stripping, 200-character title length limits, strict enum allowlists for category and priority, and a 16 KB JSON body limit in `server.ts`. |
| Raw Database Error & Field Exposure | `src/App.tsx`, `server.ts` | 120 | Raw database error messages (`errBody.message`, `errBody.hint`) and unfiltered table columns were returned directly to the browser. | Medium | Fixed | Added field-level response filtering (`filterTodoRecord`) and `sendSafeError` in `server.ts`, returning generic client-safe messages paired with a server-generated `correlationId`. |
| Missing Rate Limiting, CSRF & Security Headers | `server.ts` | 35 | The Express server lacked HTTP security headers, per-IP rate limiting, dotfile path blocking, and same-origin/header checks on state-changing requests. | Medium | Fixed | Added `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, dotfile (`/.env`, `/.git`) blocking, per-IP sliding-window rate limiting (20 writes / 60 reads per minute), and `X-Requested-With` + `Origin` verification on mutations. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| API Keys & Secrets | `server.ts`, `.env.example` | Supabase credentials are loaded exclusively on the server via `process.env.SUPABASE_URL` and `process.env.SUPABASE_ANON_KEY` and never exposed to the browser bundle. |
| Input & Query Parameter Validation | `server.ts` | Every `:id` parameter is validated against `UUID_REGEX` and URL-encoded before calling PostgREST; `title`, `category`, `priority`, and `is_completed` are strictly validated against allowlists and length bounds. |
| Safe UI Rendering | `src/App.tsx` | All task titles and metadata are rendered through React JSX text bindings with zero raw HTML injection (`dangerouslySetInnerHTML` or `innerHTML`). |
| Rate Limiting & Same-Origin Mutations | `server.ts` | All `/api/*` routes enforce per-IP rate limits (`429 Too Many Requests`) and state-changing methods (`POST`, `PATCH`, `DELETE`) verify `X-Requested-With: XMLHttpRequest` and matching `Origin` headers. |
| Response Filtering & Error Privacy | `server.ts` | Responses are filtered to public task fields only, and error handlers return generic messages with a `correlationId` instead of stack traces or database internals. |
| Dependency Security | `package.json`, `bun.lock` | Verified 261 installed packages via `bun audit` with 0 vulnerabilities found. |

## PoC Verification

### Server-Side Exposure of Supabase Credentials & Missing Mutation Guards

#### Summary
| Field | Value |
|---|---|
| Issue Type | Exposed API Key in Client Bundle & Unprotected Direct Database Mutations |
| Impact | High |
| Affected File | `src/standaloneHtmlTemplate.ts:1`, `server.ts:9` |
| Test Scenario | Inspecting client bundle for `sb_publishable_` key and sending a cross-origin `POST /api/todos` without `X-Requested-With` header |

#### How It Was Fixed
Removed the hardcoded Supabase URL and key from all client and server source files, moved database communication to `/api/todos` in `server.ts` using `process.env.SUPABASE_URL` and `process.env.SUPABASE_ANON_KEY`, and enforced `X-Requested-With: XMLHttpRequest` plus same-origin validation on all state-changing API requests.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Client loads `/src/App.tsx` and `/src/standaloneHtmlTemplate.ts` in the browser | Only UI constants (`ALLOWED_CATEGORIES`, `ALLOWED_PRIORITIES`, `MAX_TITLE_LENGTH`) exist in client code; zero credentials or Supabase URLs are bundled |
| 2 | Cross-origin attacker sends `POST /api/todos` with `{"title":"Injected"}` and no `X-Requested-With` header | Request enters `/api` security middleware at `server.ts:147` |
| 3 | Reaches header check at `server.ts:169` (`req.headers['x-requested-with'] !== 'XMLHttpRequest'`) | Rejected with HTTP `403 Forbidden` and generic correlation ID before any database call occurs |
| 4 | Final result | **Handled Safely** |

#### Conclusion
**Fix Verified** - Credentials are confined to server-side `process.env` and cross-origin forged mutation requests are blocked before reaching the database handler.

### PostgREST Filter Manipulation via Unvalidated Task ID

#### Summary
| Field | Value |
|---|---|
| Issue Type | Improper Input & ID Validation on Database Mutation Route |
| Impact | High |
| Affected File | `server.ts:288`, `server.ts:363` |
| Test Scenario | `DELETE /api/todos/00000000-0000-0000-0000-000000000000&or=(is_completed.eq.false)` |

#### How It Was Fixed
Added a strict UUID format check (`UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i`) on `:id` in `PATCH /api/todos/:id` and `DELETE /api/todos/:id`, and restricted bulk deletion on `DELETE /api/todos` strictly to `?completed=true`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Manipulated ID `00000000-0000-0000-0000-000000000000&or=(is_completed.eq.false)` arrives at `DELETE /api/todos/:id` (`server.ts:363`) | Parameter extracted as `id` at `server.ts:371` |
| 2 | Reaches UUID validation guard at `server.ts:372` (`!UUID_REGEX.test(id)`) | Fails regex validation immediately and returns HTTP `400 Bad Request` |
| 3 | Final result | **Handled Safely** |

#### Conclusion
**Fix Verified** - Non-UUID task identifiers and injected query operators are rejected at the server route boundary before any upstream database request is built.
