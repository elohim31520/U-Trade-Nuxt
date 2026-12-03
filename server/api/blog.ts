import { defineEventHandler, getQuery } from 'h3'
import blogPostsZh from '../data/blog-posts-zh.json'
import blogPostsEn from '../data/blog-posts-en.json'
import type { BlogPost } from '~/types/blog'

// htmlContent 已在建置時由 markdown 轉成 HTML、並依日期新到舊排好（nuxt.config.ts 的 generateBlogPostsPlugin），
// 這裡只負責挑資料，執行時不做任何轉換，避免吃掉 Worker 的 CPU 額度。
const blogPostsMap: Record<string, BlogPost[]> = {
	zh: blogPostsZh as BlogPost[],
	en: blogPostsEn as BlogPost[],
}

export default defineEventHandler((event) => {
	const query = getQuery(event)
	const posts = blogPostsMap[query.lang as string] ?? []

	// 帶 id 只回那一篇（文章頁用），避免把整批文章都塞進頁面 payload
	if (query.id) {
		return posts.find((post) => post.id === query.id) ?? null
	}
	return posts
})
