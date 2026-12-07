import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import { fetchWordPressPosts, positiveIntegerSchema, wordPressPostSchema, wordPressPostsSchema } from './wordpress';

const termSchema = z.object({
  id: z.int().positive(),
  name: z.string(),
  taxonomy: z.enum(['category', 'post_tag']),
});

const imageSchema = z.object({
  source_url: z.url({ protocol: /^https?$/ }),
  alt_text: z.string().catch(''),
});

const embeddedSchema = z.object({
  'wp:term': z.array(z.unknown()).catch([]),
  'wp:featuredmedia': z.array(z.unknown()).catch([]),
});

export const postSchema = z.object({
  id: positiveIntegerSchema,
  date: wordPressPostSchema.shape.date,
  title: wordPressPostSchema.shape.title,
  excerpt: wordPressPostSchema.shape.excerpt,
  content: wordPressPostSchema.shape.content,
  _embedded: embeddedSchema.optional().catch(undefined),
}).transform(({ _embedded, ...post }) => {
  const categories: { id: number; name: string }[] = [];
  const tags: typeof categories = [];

  for (const item of _embedded?.['wp:term'].flat() ?? []) {
    const term = termSchema.safeParse(item);
    if (!term.success) continue;

    const { id, name, taxonomy } = term.data;
    const terms = taxonomy === 'category' ? categories : tags;
    terms.push({ id, name });
  }

  const image = post.content.protected ? undefined : imageSchema.safeParse(_embedded?.['wp:featuredmedia'][0]).data;
  return {
    ...post,
    categories,
    tags,
    image: image?.source_url ?? null,
    imageAlt: image?.alt_text ?? '',
  };
});

export type Post = z.infer<typeof postSchema>;

export async function getPublishedPosts() {
  const query = new URLSearchParams({
    status: 'publish',
    orderby: 'id',
    order: 'asc',
    per_page: '100',
    _fields: 'id,date,title,excerpt,content,_links,_embedded',
    _embed: 'wp:term,wp:featuredmedia',
  });
  const posts = new Map<string, z.input<typeof postSchema>>();
  let totalPages = 1;
  let totalPosts = 0;

  for (let page = 1; page <= totalPages; page++) {
    query.set('page', String(page));
    const response = await fetchWordPressPosts(undefined, query);
    if (!response.ok) {
      throw new Error(`WordPress returned HTTP ${response.status} while fetching posts page ${page}`);
    }

    const pageCount = Number(response.headers.get('X-WP-TotalPages') || NaN);
    const postCount = Number(response.headers.get('X-WP-Total') || NaN);
    if (!Number.isSafeInteger(pageCount) || pageCount < 0 || !Number.isSafeInteger(postCount) || postCount < 0) {
      throw new Error(`Invalid pagination headers on WordPress posts page ${page}`);
    }
    if (page > 1 && (pageCount !== totalPages || postCount !== totalPosts)) {
      throw new Error('WordPress post count changed during the build');
    }
    totalPages = pageCount;
    totalPosts = postCount;

    for (const post of wordPressPostsSchema.parse(await response.json())) {
      const id = String(post.id);
      if (posts.has(id)) {
        throw new Error(`WordPress returned duplicate post ID ${id} during the build`);
      }
      posts.set(id, { ...post, id });
    }
  }

  if (posts.size !== totalPosts) {
    throw new Error(`Expected ${totalPosts} published WordPress posts, received ${posts.size}`);
  }
  return [...posts.values()];
}

export function plainHtml(html: string) {
  return sanitizeHtml(html, { allowedTags: [], allowedAttributes: {} }).trim();
}

export function postBodyHtml(html: string) {
  return sanitizeHtml(html, {
    allowedTags: [...sanitizeHtml.defaults.allowedTags, 'img', 'del', 'summary', 'details'],
    allowedAttributes: {
      ...sanitizeHtml.defaults.allowedAttributes,
      a: ['href', 'title', 'rel'],
      img: ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding'],
      ol: ['start', 'reversed', 'type'],
      td: ['colspan', 'rowspan'],
      th: ['colspan', 'rowspan', 'scope'],
    },
  });
}
