import 'dotenv/config';
import crypto from 'crypto';
import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TABLE_NAME = 'todos';
const ALLOWED_CATEGORIES = new Set(['Work', 'Personal', 'Study']);
const ALLOWED_PRIORITIES = new Set(['Low', 'Medium', 'High']);
const MAX_TITLE_LENGTH = 200;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Server-side in-memory priority map fallback when remote table has not yet migrated the priority column
const serverPriorityStore = new Map<string, 'Low' | 'Medium' | 'High'>();

interface RateBucket {
  readCount: number;
  writeCount: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateBucket>();
const RATE_WINDOW_MS = 60 * 1000;
const MAX_READS_PER_MIN = 60;
const MAX_WRITES_PER_MIN = 20;

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateLimitStore.entries()) {
    if (now > bucket.resetAt) {
      rateLimitStore.delete(key);
    }
  }
}, 60 * 1000);

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function getSupabaseConfig(): { restEndpoint: string; headers: Record<string, string> } | null {
  const rawUrl = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const rawKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  if (!rawUrl || !rawKey) {
    return null;
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return null;
    }
  } catch {
    return null;
  }

  return {
    restEndpoint: `${rawUrl}/rest/v1/${TABLE_NAME}`,
    headers: {
      apikey: rawKey,
      Authorization: `Bearer ${rawKey}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation'
    }
  };
}

function sanitizeTitle(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  // Strip control characters
  const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, '').trim();
  if (cleaned.length === 0 || cleaned.length > MAX_TITLE_LENGTH) {
    return null;
  }
  return cleaned;
}

function filterTodoRecord(
  raw: Record<string, unknown>,
  fallbackPriority?: 'Low' | 'Medium' | 'High'
) {
  const id = typeof raw.id === 'string' && UUID_REGEX.test(raw.id) ? raw.id : String(raw.id || '');
  const rawCategory = typeof raw.category === 'string' && ALLOWED_CATEGORIES.has(raw.category)
    ? (raw.category as 'Work' | 'Personal' | 'Study')
    : 'Work';

  const rawPriority =
    typeof raw.priority === 'string' && ALLOWED_PRIORITIES.has(raw.priority)
      ? (raw.priority as 'Low' | 'Medium' | 'High')
      : fallbackPriority || serverPriorityStore.get(id) || 'Medium';

  if (id) {
    serverPriorityStore.set(id, rawPriority);
  }

  // Strictly return only public task fields (never return internal user_id or extra database columns)
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title.slice(0, MAX_TITLE_LENGTH) : '',
    category: rawCategory,
    priority: rawPriority,
    is_completed: Boolean(raw.is_completed),
    created_at: typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString()
  };
}

function sendSafeError(res: Response, status: number, publicMessage: string) {
  const correlationId = crypto.randomUUID();
  res.status(status).json({
    error: publicMessage,
    correlationId
  });
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  // 1. Security Headers & Dotfile Exposure Protection
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()');

    // Block direct access to sensitive dotfiles (.env, .git) while allowing Vite's /node_modules/.vite/ cache
    const decodedPath = decodeURIComponent(req.path);
    if (/^\/(?:\.env|\.git)(?:\/|\.|$)/i.test(decodedPath)) {
      res.status(404).end();
      return;
    }

    next();
  });

  // 2. API Rate Limiting & CSRF / Same-Origin Guard on /api/*
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');

    const ip = getClientIp(req);
    const now = Date.now();
    let bucket = rateLimitStore.get(ip);
    if (!bucket || now > bucket.resetAt) {
      bucket = { readCount: 0, writeCount: 0, resetAt: now + RATE_WINDOW_MS };
      rateLimitStore.set(ip, bucket);
    }

    const isMutation = req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';
    if (isMutation) {
      bucket.writeCount += 1;
      if (bucket.writeCount > MAX_WRITES_PER_MIN) {
        res.setHeader('Retry-After', '60');
        sendSafeError(res, 429, 'Too many task updates. Please wait a moment and try again.');
        return;
      }

      // Enforce custom header and same-origin verification on state-changing requests
      const requestedWith = req.headers['x-requested-with'];
      if (requestedWith !== 'XMLHttpRequest') {
        sendSafeError(res, 403, 'Request rejected: missing security verification header.');
        return;
      }

      const origin = req.headers.origin;
      if (origin) {
        try {
          const originHost = new URL(origin).host;
          const expectedHost = (req.headers['x-forwarded-host'] as string) || req.headers.host || '';
          if (expectedHost && originHost !== expectedHost.split(',')[0].trim()) {
            sendSafeError(res, 403, 'Cross-origin mutation request denied.');
            return;
          }
        } catch {
          sendSafeError(res, 403, 'Invalid request origin.');
          return;
        }
      }
    } else {
      bucket.readCount += 1;
      if (bucket.readCount > MAX_READS_PER_MIN) {
        res.setHeader('Retry-After', '60');
        sendSafeError(res, 429, 'Too many requests. Please slow down.');
        return;
      }
    }

    next();
  });

  // 3. GET /api/todos — Fetch tasks with field-level response filtering
  app.get('/api/todos', async (_req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config) {
      sendSafeError(res, 503, 'Database connection is not configured on the server.');
      return;
    }

    try {
      const response = await fetch(
        `${config.restEndpoint}?select=id,title,category,is_completed,created_at&order=created_at.desc`,
        {
          method: 'GET',
          headers: config.headers
        }
      );

      // Try selecting priority column as well if present
      let data: unknown;
      if (response.ok) {
        data = await response.json();
      } else {
        sendSafeError(res, 502, 'Unable to load tasks from the database.');
        return;
      }

      const filtered = Array.isArray(data)
        ? data.map((row) => filterTodoRecord(row as Record<string, unknown>))
        : [];
      res.json(filtered);
    } catch {
      sendSafeError(res, 502, 'Database service is temporarily unreachable.');
    }
  });

  // 4. POST /api/todos — Create task with strict schema and length validation
  app.post('/api/todos', async (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config) {
      sendSafeError(res, 503, 'Database connection is not configured on the server.');
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const title = sanitizeTitle(body.title);
    const category = body.category;
    const priority = body.priority ?? 'Medium';

    if (!title) {
      sendSafeError(res, 400, `Task title must be between 1 and ${MAX_TITLE_LENGTH} characters.`);
      return;
    }
    if (typeof category !== 'string' || !ALLOWED_CATEGORIES.has(category)) {
      sendSafeError(res, 400, 'Invalid task category.');
      return;
    }
    if (typeof priority !== 'string' || !ALLOWED_PRIORITIES.has(priority)) {
      sendSafeError(res, 400, 'Invalid task priority level.');
      return;
    }

    const validPriority = priority as 'Low' | 'Medium' | 'High';

    try {
      let response = await fetch(config.restEndpoint, {
        method: 'POST',
        headers: config.headers,
        body: JSON.stringify({
          title,
          category,
          priority: validPriority,
          is_completed: false
        })
      });

      if (!response.ok) {
        response = await fetch(config.restEndpoint, {
          method: 'POST',
          headers: config.headers,
          body: JSON.stringify({
            title,
            category,
            is_completed: false
          })
        });
      }

      if (!response.ok) {
        sendSafeError(res, 502, 'Could not create task record.');
        return;
      }

      const inserted = await response.json();
      const firstRow = Array.isArray(inserted) && inserted[0] ? inserted[0] : null;
      if (!firstRow) {
        sendSafeError(res, 502, 'Task creation returned an empty result.');
        return;
      }

      res.status(201).json(filterTodoRecord(firstRow as Record<string, unknown>, validPriority));
    } catch {
      sendSafeError(res, 502, 'Unable to save task right now.');
    }
  });

  // 5. PATCH /api/todos/:id — Update task with strict UUID & field validation
  app.patch('/api/todos/:id', async (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config) {
      sendSafeError(res, 503, 'Database connection is not configured on the server.');
      return;
    }

    const id = String(req.params.id || '');
    if (!UUID_REGEX.test(id)) {
      sendSafeError(res, 400, 'Invalid task identifier format.');
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const updatePayload: Record<string, unknown> = {};
    let updatedPriority: 'Low' | 'Medium' | 'High' | undefined;

    if (body.title !== undefined) {
      const cleanTitle = sanitizeTitle(body.title);
      if (!cleanTitle) {
        sendSafeError(res, 400, `Task title must be between 1 and ${MAX_TITLE_LENGTH} characters.`);
        return;
      }
      updatePayload.title = cleanTitle;
    }

    if (body.is_completed !== undefined) {
      if (typeof body.is_completed !== 'boolean') {
        sendSafeError(res, 400, 'Completion status must be a boolean.');
        return;
      }
      updatePayload.is_completed = body.is_completed;
    }

    if (body.priority !== undefined) {
      if (typeof body.priority !== 'string' || !ALLOWED_PRIORITIES.has(body.priority)) {
        sendSafeError(res, 400, 'Invalid priority level.');
        return;
      }
      updatedPriority = body.priority as 'Low' | 'Medium' | 'High';
      serverPriorityStore.set(id, updatedPriority);
    }

    if (Object.keys(updatePayload).length === 0 && !updatedPriority) {
      sendSafeError(res, 400, 'No valid fields provided for update.');
      return;
    }

    try {
      if (Object.keys(updatePayload).length > 0) {
        const response = await fetch(
          `${config.restEndpoint}?id=eq.${encodeURIComponent(id)}`,
          {
            method: 'PATCH',
            headers: config.headers,
            body: JSON.stringify(updatePayload)
          }
        );

        if (!response.ok) {
          sendSafeError(res, 502, 'Could not update task.');
          return;
        }

        const updatedRows = await response.json();
        const row = Array.isArray(updatedRows) && updatedRows[0] ? updatedRows[0] : { id, ...updatePayload };
        res.json(filterTodoRecord(row as Record<string, unknown>, updatedPriority));
        return;
      }

      res.json({ id, priority: updatedPriority });
    } catch {
      sendSafeError(res, 502, 'Unable to update task right now.');
    }
  });

  // 6. DELETE /api/todos/:id — Delete single task with strict UUID validation
  app.delete('/api/todos/:id', async (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config) {
      sendSafeError(res, 503, 'Database connection is not configured on the server.');
      return;
    }

    const id = String(req.params.id || '');
    if (!UUID_REGEX.test(id)) {
      sendSafeError(res, 400, 'Invalid task identifier format.');
      return;
    }

    try {
      const response = await fetch(`${config.restEndpoint}?id=eq.${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: config.headers
      });

      if (!response.ok) {
        sendSafeError(res, 502, 'Could not delete task.');
        return;
      }

      serverPriorityStore.delete(id);
      res.json({ ok: true, id });
    } catch {
      sendSafeError(res, 502, 'Unable to delete task right now.');
    }
  });

  // 7. DELETE /api/todos?completed=true — Bulk clear completed tasks safely
  app.delete('/api/todos', async (req: Request, res: Response) => {
    const config = getSupabaseConfig();
    if (!config) {
      sendSafeError(res, 503, 'Database connection is not configured on the server.');
      return;
    }

    if (req.query.completed !== 'true') {
      sendSafeError(res, 400, 'Bulk delete is restricted to completed tasks only.');
      return;
    }

    try {
      const response = await fetch(`${config.restEndpoint}?is_completed=eq.true`, {
        method: 'DELETE',
        headers: config.headers
      });

      if (!response.ok) {
        sendSafeError(res, 502, 'Could not clear completed tasks.');
        return;
      }

      res.json({ ok: true });
    } catch {
      sendSafeError(res, 502, 'Unable to clear completed tasks right now.');
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SupaTasks server running on port ${PORT}`);
  });
}

startServer();
