import type { APIRoute } from 'astro';
import { Hono, type Context } from 'hono';
import {
  fetchWordPressPosts,
  positiveIntegerSchema,
  wordPressErrorSchema,
  wordPressPostSchema,
  wordPressPostsSchema,
} from '../../lib/wordpress';

export const prerender = false;

const app = new Hono({ strict: false }).basePath('/api');

app.get('/health', (c) => c.json({ status: 'ok' }));

app.get('/posts', (c) => getWordPressPosts(c));

app.get('/posts/:id', (c) => {
  const id = positiveIntegerSchema.safeParse(c.req.param('id'));
  if (!id.success) {
    return c.json({ error: 'Invalid post ID' }, 400);
  }

  return getWordPressPosts(c, id.data);
});

async function getWordPressPosts(c: Context, id?: number) {
  try {
    const query = new URLSearchParams();
    if (id === undefined) {
      for (const name of ['page', 'per_page']) {
        const value = c.req.query(name);
        if (value !== undefined) {
          query.set(name, value);
        }
      }
    }

    const response = await fetchWordPressPosts(id, query);
    const body: unknown = await response.json();

    if (!response.ok) {
      if (id === undefined && response.status === 400) {
        return c.json(wordPressErrorSchema.parse(body), 400);
      }

      if (id !== undefined && [401, 403, 404].includes(response.status)) {
        return c.json({ error: 'Post not found' }, 404);
      }

      throw new Error(`WordPress returned ${response.status}`);
    }

    const data = id === undefined ? wordPressPostsSchema.parse(body) : wordPressPostSchema.parse(body);
    for (const name of ['X-WP-Total', 'X-WP-TotalPages']) {
      const value = response.headers.get(name);
      if (value !== null) {
        c.header(name, value);
      }
    }
    return c.json(data, 200);
  } catch {
    return c.json({ error: 'WordPress request failed' }, 502);
  }
}

export const ALL: APIRoute = ({ request }) => app.fetch(request);
