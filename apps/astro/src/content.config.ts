import { defineCollection } from 'astro:content';
import { getPublishedPosts, postSchema } from './lib/posts';

const posts = defineCollection({
  loader: getPublishedPosts,
  schema: postSchema,
});

export const collections = { posts };
