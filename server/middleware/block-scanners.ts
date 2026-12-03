/**
 * 掃描器／爬蟲亂試的網址（/.env、/wp-login.php、/.git/config…）直接回純文字 404。
 *
 * 不擋的話，每個亂試的網址都會讓 Nuxt 完整 SSR 一次 404 頁（版型、選單、i18n 全跑一遍），
 * 冷啟動時一次就要幾十 ms CPU，遠超過 Cloudflare 免費方案每個請求 10ms 的上限。
 *
 * 只會看到「不是靜態檔」的請求：public／預先渲染的檔案在 Nitro 的 Cloudflare 入口就交給 ASSETS 了，
 * 不會走到這裡，所以 robots.txt、sitemap 這些真的存在的檔案不受影響。
 */

// 站上沒有任何頁面或 API 會用到這些副檔名（公司代號如 BRK.B 的「B」不在名單內）
const BLOCKED_EXTENSIONS = new Set([
	'php', 'asp', 'aspx', 'jsp', 'cgi', 'pl', 'env', 'sql', 'bak', 'old', 'backup', 'swp',
	'zip', 'tar', 'gz', 'tgz', 'rar', '7z', 'ini', 'cfg', 'conf', 'config', 'yml', 'yaml', 'log', 'xml', 'txt',
])

const BLOCKED_PREFIXES = ['/wp-', '/wordpress', '/cgi-bin', '/phpmyadmin', '/xmlrpc']

export const isScannerPath = (pathname: string): boolean => {
	const path = pathname.toLowerCase()
	const segments = path.split('/')

	// 點開頭的路徑段：/.env、/.git/config、/.well-known/…（站上沒有這類網址）
	if (segments.some((segment) => segment.startsWith('.'))) return true

	if (BLOCKED_PREFIXES.some((prefix) => path.startsWith(prefix))) return true

	const last = segments[segments.length - 1] ?? ''
	const dot = last.lastIndexOf('.')
	return dot > 0 && BLOCKED_EXTENSIONS.has(last.slice(dot + 1))
}

export default defineEventHandler((event) => {
	// 建置時的預先渲染也會走這支（sitemap_index.xml、__sitemap__/*.xml 就是這時產生的），不能擋
	if (import.meta.prerender) return
	if (!isScannerPath(event.path.split('?')[0] ?? '')) return

	setResponseStatus(event, 404)
	setResponseHeader(event, 'Content-Type', 'text/plain; charset=utf-8')
	return 'Not Found'
})
