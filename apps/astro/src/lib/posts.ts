import sanitizeHtml from 'sanitize-html';
import { z } from 'zod';
import { fetchWordPressPosts, wordPressPostSchema } from './wordpress';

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

const postMetadataSchema = z.object({
  date: wordPressPostSchema.shape.date,
  title: wordPressPostSchema.shape.title,
  _embedded: embeddedSchema.optional().catch(undefined),
});

const postSummarySchema = postMetadataSchema.extend({
  id: wordPressPostSchema.shape.id,
  excerpt: wordPressPostSchema.shape.excerpt,
}).transform(withPostMetadata);

const postDetailSchema = postMetadataSchema.extend({
  content: wordPressPostSchema.shape.content,
}).transform(withPostMetadata);

export type PostSummary = z.infer<typeof postSummarySchema>;

function withPostMetadata<T extends z.infer<typeof postMetadataSchema>>({ _embedded, ...post }: T) {
  const categories: { id: number; name: string }[] = [];
  const tags: typeof categories = [];

  for (const item of _embedded?.['wp:term'].flat() ?? []) {
    const term = termSchema.safeParse(item);
    if (!term.success) continue;

    const { id, name, taxonomy } = term.data;
    const terms = taxonomy === 'category' ? categories : tags;
    terms.push({ id, name });
  }

  const image = imageSchema.safeParse(_embedded?.['wp:featuredmedia'][0]).data;
  return {
    ...post,
    categories,
    tags,
    image: image?.source_url ?? null,
    imageAlt: image?.alt_text ?? '',
  };
}

function postQuery(fields: string) {
  return new URLSearchParams({
    _fields: `${fields},_links,_embedded`,
    _embed: 'wp:term,wp:featuredmedia',
  });
}

export async function getPosts(page: number) {
  try {
    const query = postQuery('id,date,title,excerpt');
    query.set('page', String(page));
    const response = await fetchWordPressPosts(undefined, query);
    if (response.status === 400 && page > 1) {
      return { status: 404 } as const;
    }
    if (!response.ok) {
      return { status: 502 } as const;
    }

    const posts = postSummarySchema.array().parse(await response.json());
    const totalPages = Number(response.headers.get('X-WP-TotalPages') ?? 1);
    if (page > 1 && page > totalPages) {
      return { status: 404 } as const;
    }
    return { status: 200, posts, totalPages } as const;
  } catch {
    return { status: 502 } as const;
  }
}

export async function getPost(id: number) {
  try {
    const query = postQuery('date,title,content');
    const response = await fetchWordPressPosts(id, query);
    if ([401, 403, 404].includes(response.status)) {
      return { status: 404 } as const;
    }
    if (!response.ok) {
      return { status: 502 } as const;
    }

    const post = postDetailSchema.parse(await response.json());
    return { status: 200, post } as const;
  } catch {
    return { status: 502 } as const;
  }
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
