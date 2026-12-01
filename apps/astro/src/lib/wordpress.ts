import { getSecret } from 'astro:env/server';
import { z } from 'zod';

export const positiveIntegerSchema = z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.int());

const renderedSchema = z.looseObject({ rendered: z.string() });

export const wordPressPostSchema = z.looseObject({
  id: z.int().positive(),
  date: z.iso.datetime({ local: true }).nullable(),
  title: renderedSchema,
  excerpt: renderedSchema.extend({ protected: z.boolean().optional() }),
  content: renderedSchema.extend({ protected: z.boolean() }),
  date_gmt: z.string().nullable().optional(),
  modified: z.string().nullable().optional(),
  modified_gmt: z.string().nullable().optional(),
  guid: renderedSchema.optional(),
  slug: z.string().optional(),
  link: z.string().optional(),
  status: z.string().optional(),
  type: z.string().optional(),
  author: z.int().nonnegative().optional(),
  featured_media: z.int().nonnegative().optional(),
  categories: z.array(z.int().positive()).optional(),
  tags: z.array(z.int().positive()).optional(),
  comment_status: z.string().optional(),
  ping_status: z.string().optional(),
  format: z.string().optional(),
  meta: z.json().optional(),
  sticky: z.boolean().optional(),
  template: z.string().optional(),
});

export const wordPressPostsSchema = wordPressPostSchema.array();

export const wordPressErrorSchema = z.looseObject({
  code: z.union([z.string(), z.int()]),
  message: z.string(),
  data: z.json().optional(),
});

export type WordPressPost = z.infer<typeof wordPressPostSchema>;

export function fetchWordPressPosts(id?: number, query = new URLSearchParams()) {
  const url = new URL(getSecret('WORDPRESS_URL') ?? 'http://localhost:8080/');
  url.searchParams.set('rest_route', id === undefined ? '/wp/v2/posts' : `/wp/v2/posts/${id}`);

  for (const [name, value] of query) {
    url.searchParams.set(name, value);
  }

  return fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
  });
}
