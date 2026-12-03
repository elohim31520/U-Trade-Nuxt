const GOOGLE_CLIENT_ID = process.env.VITE_GOOGLE_CLIENT_ID
import fs from 'node:fs'
import path from 'node:path'
import matter from 'gray-matter'
import { marked } from 'marked'
import tailwindcss from '@tailwindcss/vite'
const API_BASE_URL = process.env.VITE_API_URL
const KV_URL = process.env.VITE_KV_HOST
const WEB_DOMAIN = process.env.WEB_DOMAIN

/**
 * 每篇文章頁的網址（en 無前綴、zh 加 /zh），建置時預先渲染成靜態 HTML。
 * 文章內容只在建置時才會變，沒必要每次請求都在 Worker 上 SSR（免費方案每次請求只有 10ms CPU）。
 */
const blogPostRoutes = () =>
	(['en', 'zh'] as const).flatMap((lang) =>
		fs
			.readdirSync(path.join(process.cwd(), 'blogs', 'info', lang))
			.filter((file) => file.endsWith('.md'))
			.map((file) => `${lang === 'zh' ? '/zh' : ''}/post/${file.replace('.md', '')}`)
	)

const generateBlogPostsPlugin = (lang: string) => {
	return {
		name: 'generate-blog-posts',
		async buildStart() {
			// @ts-ignore
			const blogPosts: BlogPost[] = []
			const postsDirectory = path.join(process.cwd(), 'blogs', 'info', lang)
			const files = await fs.promises.readdir(postsDirectory)

			for (const file of files) {
				if (file.endsWith('.md')) {
					const filePath = path.join(postsDirectory, file)
					const fileContent = await fs.promises.readFile(filePath, 'utf-8')

					const { data: meta, content } = matter(fileContent)

					const id = file.replace('.md', '')
					blogPosts.push({
						id,
						title: meta.title || id,
						// markdown 在建置時就轉成 HTML，/api/blog 執行時不用再跑 marked（冷啟動時光這步就超過 10ms CPU）
						htmlContent: await marked(content),
						excerpt: meta.excerpt,
						image: meta.image || '',
						publishDate: meta.publishDate,
						author: meta.author,
						categories: meta.categories,
						tags: meta.tags,
					})
				}
			}
			// 新的在前，/api/blog 直接回傳不用再排序
			blogPosts.sort((a, b) => +new Date(b.publishDate) - +new Date(a.publishDate))
			fs.writeFileSync(
				path.join(process.cwd(), 'server/data/', `blog-posts-${lang}.json`),
				JSON.stringify(blogPosts, null, 2)
			)
		},
	}
}

// https://nuxt.com/docs/api/configuration/nuxt-config
export default defineNuxtConfig({
	compatibilityDate: '2025-07-15',
	devtools: { enabled: false },

	nitro: {
		preset: 'cloudflare-pages',

		cloudflare: {
			deployConfig: true,
			nodeCompat: true,
			pages: {
				// Cloudflare 的 _routes.json 最多 100 條規則，Nitro 預設逐檔列出 public 檔案，
				// 600 多個檔案只列得進前 100 個，其餘（大部分公司 logo）每次都會叫醒 Worker。
				// 整個資料夾用萬用字元排除，直接由 Pages 靜態服務，不算 Worker 請求也不吃 CPU。
				// 只放「沒有同名頁面」的資料夾：/card-pack、/my 是頁面路由，不放進來。
				routes: {
					exclude: ['/logo/*', '/blog/*', '/hot/*', '/avatar/*', '/mock/*', '/card-pack-cosmic/*'],
				},
			},
		},

		prerender: {
			routes: blogPostRoutes(),
		},
	},

	modules: [
		'nitro-cloudflare-dev',
		'@nuxtjs/i18n',
		'@pinia/nuxt',
		'@vant/nuxt',
		'@vueuse/nuxt',
		'./modules/nuxt4-lodash',
		'@nuxtjs/sitemap',
		[
			'nuxt-vue3-google-signin',
			{
				clientId: GOOGLE_CLIENT_ID,
			},
		],
		// app/pages/dev/** 是本機專用的學習／除錯頁（例如 /dev/three）。nuxt dev 以外一律從路由表拿掉，
		// build／generate 就不會產生它們的 chunk 與路由，也不會被部署到 Cloudflare。
		(_options, nuxt) => {
			if (nuxt.options.dev) return
			nuxt.hook('pages:extend', (pages) => {
				for (let i = pages.length - 1; i >= 0; i--) {
					if (pages[i].file?.includes('/pages/dev/')) pages.splice(i, 1)
				}
			})
		},
	],
	site: {
		url: WEB_DOMAIN
	},
	sitemap: {
		// 建置時就產生 sitemap 靜態檔；不然每次爬蟲來抓都要在 Worker 上即時組 XML
		zeroRuntime: true,
	},
	i18n: {
		locales: [
			{ code: 'en', file: 'en.json', language: 'en-US' },
			{ code: 'zh', file: 'zh-TW.json', language: 'zh-TW' },
		],
		defaultLocale: 'en',
		strategy: 'prefix_except_default',
		detectBrowserLanguage: false,
	},
	devServer: {
		port: 5177,
	},
	vant: {
		lazyload: true,
		importStyle: true,
	},
	lodash4: {
		prefix: '_',
		upperAfterPrefix: false,
	},
	app: {
		baseURL: '/',
	},
	vite: {
		vue: {
			script: {
				defineModel: true,
			},
		},
		plugins: [tailwindcss(), generateBlogPostsPlugin('zh'), generateBlogPostsPlugin('en')],
		base: '/',
		build: {
			assetsDir: '_nuxt',
		},
	},
	typescript: {
		tsConfig: {
			compilerOptions: {
				module: 'esnext',
			},
		},
	},
	css: ['./app/assets/main.css'],
	ssr: true,
	routeRules: (() => {
		// 純 CSR 路由(不需要 SEO,登入態相關頁面)
		const csrRoutes = [
			'/add-transaction',
			'/m7',
			'/my',
			'/portfolio',
			'/records',
			'/market-metrics',
			'/card-pack',
		]

		// 建置時預先渲染成靜態 HTML 的路由：SSR 內容不依賴請求（沒有 SSR 抓資料、登入狀態由 client 補），
		// 不需要每次請求都叫醒 Worker 重新渲染（冷啟動一次 SSR 就超過免費方案 10ms CPU）
		const prerenderRoutes = ['/heatmap', '/monte-carlo-simulation', '/svg']

		// 有 swr 快取的路由
		const swrRoutes: Record<string, number | boolean> = {
			'/market-summary': 3600,
			'/companies': 3600,
			'/volatile-stock': true,
		}

		const rules: Record<string, any> = {
			'/posts/**': { prerender: true },
			'/zh/posts/**': { prerender: true },
			'/': { swr: 300 },
			'/zh': { swr: 300 },
			// 登入／註冊改成彈窗，舊網址導回首頁並開彈窗（plugins/authModalFromQuery.client.ts 接手）
			'/login': { redirect: { to: '/?auth=login', statusCode: 302 } },
			'/zh/login': { redirect: { to: '/zh?auth=login', statusCode: 302 } },
			'/register': { redirect: { to: '/?auth=register', statusCode: 302 } },
			'/zh/register': { redirect: { to: '/zh?auth=register', statusCode: 302 } },
		}

		// 補齊 CSR 路由(en 無前綴 + zh 加 /zh 前綴)
		for (const route of csrRoutes) {
			rules[route] = { ssr: false }
			rules[`/zh${route}`] = { ssr: false }
		}

		// 補齊預先渲染路由
		for (const route of prerenderRoutes) {
			rules[route] = { prerender: true }
			rules[`/zh${route}`] = { prerender: true }
		}

		// 補齊 swr 路由
		for (const [route, value] of Object.entries(swrRoutes)) {
			rules[route] = { swr: value }
			rules[`/zh${route}`] = { swr: value }
		}

		return rules
	})(),
	runtimeConfig: {
		kvUrl: KV_URL,
		apiBaseUrl: API_BASE_URL,
		public: {
			isProduction: !import.meta.dev
		}
	}
})
