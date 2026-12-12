/**
 * 微信读书 · 单本书热门划线抓取脚本（半自动 · 离线运行）
 *
 * ⚠️ 重要说明：
 * 1. 微信读书没有公开 API，本脚本依赖网页端内部接口，接口/签名随时可能变化，
 *    失效属于正常情况——它不是稳定服务，只用于"一次性采集一批种子内容"。
 * 2. 请仅抓取你个人账号可见的内容，遵守微信读书用户协议，不要高频/批量请求。
 * 3. 本脚本在你本机运行，需要你先登录网页版拿到 Cookie（见下方步骤）。
 *
 * 使用方法：
 *   a. 浏览器打开 https://weread.qq.com 并登录
 *   b. F12 → Network → 任意请求 → 复制请求头里的 Cookie 值
 *   c. 把书单与 Cookie 填到下方 CONFIG
 *   d. node scripts/crawl-weread.mjs
 *   e. 生成的 JSON 可直接合并进 src/data/bookNotes.js
 *
 * 若要适配新接口：在 fetchBookMarks 里替换接口地址与字段解析即可。
 */

const CONFIG = {
  // 书名 → 微信读书 bookId（在书详情页 URL /web/reader/<bookId> 中可见）
  books: [
    // { title: '被讨厌的勇气', bookId: 'xxxxxxxx' },
  ],
  cookie: '粘贴你的 Cookie',
  minLikes: 50,      // 只保留点赞数 >= 该值的划线
  limitPerBook: 20,  // 每本书最多保留条数
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

function assertConfig() {
  if (!CONFIG.books.length) throw new Error('请先在 CONFIG.books 填入至少一本书的 { title, bookId }')
  if (!CONFIG.cookie || CONFIG.cookie.includes('粘贴')) throw new Error('请先在 CONFIG.cookie 填入登录后的 Cookie')
}

/**
 * 抓单本书的划线/热门标注。
 * 接口为微信读书网页端内部接口示例，可能已变更；失效时请在浏览器 Network 面板
 * 搜索 "mark" 或 "review"，找到真实接口后替换下面 URL 与 res 解析逻辑。
 */
async function fetchBookMarks(bookId) {
  const url = `https://weread.qq.com/web/book/readmark?bookId=${bookId}`.replace('}', '')
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Cookie': CONFIG.cookie,
      'Referer': 'https://weread.qq.com/',
    },
  })
  if (!res.ok) throw new Error(`请求失败 HTTP ${res.status}（接口可能已变更或 Cookie 失效）`)
  const json = await res.json()

  // 兼容常见返回结构：marks / reviews / chapters[...].marks
  const raw = json.marks || json.reviews || json.data?.marks || []
  return raw.map((m, i) => ({
    id: `q-${bookId}-${i + 1}`,
    content: (m.markText || m.content || m.text || '').trim(),
    type: m.type === 'review' ? '书评' : m.type === 'thought' ? '想法' : '划线',
    likes: Number(m.totalLikeCount ?? m.likes ?? m.likeCount ?? 0),
    page: m.chapterName || m.chapter || '',
    sourceUrl: `https://weread.qq.com/web/reader/${bookId}`,
  })).filter(q => q.content && q.likes >= CONFIG.minLikes)
}

async function main() {
  assertConfig()
  const output = []
  for (const book of CONFIG.books) {
    process.stdout.write(`正在抓取《${book.title}》... `)
    try {
      const quotes = (await fetchBookMarks(book.bookId))
        .sort((a, b) => b.likes - a.likes)
        .slice(0, CONFIG.limitPerBook)
      output.push({
        id: `book-${book.bookId}`,
        title: book.title,
        author: '待补充',
        category: '待补充',
        cover: 'from-sky-400 to-indigo-500',
        rating: 0,
        ratingCount: '',
        readers: '',
        sourceUrl: `https://weread.qq.com/web/reader/${book.bookId}`,
        intro: '',
        quotes,
      })
      console.log(`✓ ${quotes.length} 条`)
    } catch (err) {
      console.log(`✗ ${err.message}`)
    }
    // 轻微延迟，避免高频请求
    await new Promise(r => setTimeout(r, 800))
  }
  const fs = await import('node:fs/promises')
  const outPath = new URL('../tmp_weread_quotes.json', import.meta.url)
  await fs.writeFile(outPath, JSON.stringify(output, null, 2), 'utf8')
  console.log(`\n完成，结果已写入 ${outPath.pathname}`)
  console.log('请人工核对后合并进 src/data/bookNotes.js（rating/author/category 等字段需手动补全）。')
}

main().catch(err => { console.error(err.message); process.exit(1) })
