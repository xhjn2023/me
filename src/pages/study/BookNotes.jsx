import { useState, useEffect, useMemo } from 'react'
import { BOOK_NOTES, BOOK_CATEGORIES } from '../../data/bookNotes'
import { lifeRecordsApi, todayStr } from '../../db/database'
import {
  Card, ChipGroup, Icon, Badge, EmptyState, SectionHeader, showToast,
} from '../../components/ui'

// 收藏标记：写入 life_records 时用该 tag 标识来源，用 quoteId 作为独立 tag 便于反查
const FAV_TAG = '微信读书'
const FAV_TYPE = 'book_quote'
const quoteTag = (id) => `quote:${id}`

const TYPE_STYLE = {
  划线: { icon: 'penLine', cls: 'bg-sky-50 text-sky-600' },
  想法: { icon: 'lightbulb', cls: 'bg-amber-50 text-amber-600' },
  书评: { icon: 'messageCircle', cls: 'bg-violet-50 text-violet-600' },
}

function formatLikes(n) {
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`
  return String(n)
}

/** 单条划线卡片 */
function QuoteCard({ quote, book, favId, onToggleFav }) {
  const style = TYPE_STYLE[quote.type] || TYPE_STYLE['划线']
  const favorited = Boolean(favId)
  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${style.cls}`}>
          <Icon name={style.icon} size={14} />
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-wrap break-words">
            {quote.content}
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-2.5 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1 text-rose-500">
              <Icon name="heart" size={12} /> {formatLikes(quote.likes)} 人点赞
            </span>
            {quote.page && <span>{quote.page}</span>}
            <Badge color="slate">{quote.type}</Badge>
          </div>
        </div>
      </div>
      <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-100">
        <button
          onClick={() => onToggleFav(quote, book)}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition btn-press ${
            favorited
              ? 'bg-amber-50 text-amber-600'
              : 'bg-slate-50 text-slate-400 hover:text-amber-600 hover:bg-amber-50'
          }`}
        >
          <Icon name="star" size={14} fill={favorited ? 'currentColor' : 'none'} />
          {favorited ? '已收藏' : '收藏'}
        </button>
        {quote.sourceUrl && (
          <a
            href={quote.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-sky-600 bg-sky-50 hover:bg-sky-100 transition btn-press ml-auto"
          >
            原文 <Icon name="externalLink" size={13} />
          </a>
        )}
      </div>
    </Card>
  )
}

/** 书卡片 */
function BookCard({ book, onOpen }) {
  return (
    <Card
      onClick={onOpen}
      className="p-3.5 cursor-pointer active:scale-[0.98] transition btn-press"
    >
      <div className="flex gap-3">
        <div className={`w-14 h-20 rounded-lg bg-gradient-to-br ${book.cover} flex items-center justify-center text-white flex-shrink-0 shadow-sm`}>
          <Icon name="bookOpen" size={22} />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="font-semibold text-slate-800 truncate">{book.title}</h3>
          <p className="text-xs text-slate-400 mt-0.5 truncate">{book.author}</p>
          {book.rating > 0 && (
            <p className="text-xs text-amber-600 mt-1.5 inline-flex items-center gap-1">
              <Icon name="star" size={12} fill="currentColor" /> {book.rating}
              {book.ratingCount && <span className="text-slate-400">({book.ratingCount})</span>}
            </p>
          )}
          <p className="text-[11px] text-slate-400 mt-1">{book.quotes.length} 条优质划线</p>
        </div>
        <span className="self-center text-slate-300"><Icon name="chevronRight" size={16} /></span>
      </div>
      {book.intro && <p className="text-xs text-slate-400 mt-2.5 line-clamp-2 leading-relaxed">{book.intro}</p>}
    </Card>
  )
}

export default function BookNotes() {
  const [view, setView] = useState('books') // books | all | fav
  const [selectedBook, setSelectedBook] = useState(null)
  const [category, setCategory] = useState('全部')
  const [keyword, setKeyword] = useState('')
  const [favMap, setFavMap] = useState({}) // quoteId -> life_record id

  // 加载已收藏划线的映射
  useEffect(() => {
    lifeRecordsApi.search({ favoritedOnly: true }).then(rows => {
      const map = {}
      for (const row of rows || []) {
        if (row.type !== FAV_TYPE) continue
        const tags = Array.isArray(row.tags) ? row.tags : []
        const qTag = tags.find(t => typeof t === 'string' && t.startsWith('quote:'))
        if (qTag) map[qTag.slice(6)] = row.id
      }
      setFavMap(map)
    }).catch(() => {})
  }, [])

  // 筛选：分类 + 关键词（书名/作者/划线内容）
  const filteredBooks = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return BOOK_NOTES.filter(b => {
      if (category !== '全部' && b.category !== category) return false
      if (!kw) return true
      return b.title.toLowerCase().includes(kw)
        || b.author.toLowerCase().includes(kw)
        || (b.intro || '').toLowerCase().includes(kw)
        || b.quotes.some(q => q.content.toLowerCase().includes(kw))
    })
  }, [category, keyword])

  // 全部划线流 / 我的收藏：按点赞降序
  const flatQuotes = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const withBook = []
    for (const b of BOOK_NOTES) {
      if (category !== '全部' && b.category !== category) continue
      for (const q of b.quotes) {
        if (view === 'fav' && !favMap[q.id]) continue
        if (kw && !q.content.toLowerCase().includes(kw) && !b.title.toLowerCase().includes(kw)) continue
        withBook.push({ quote: q, book: b })
      }
    }
    return withBook.sort((a, b) => b.quote.likes - a.quote.likes)
  }, [category, keyword, view, favMap])

  async function toggleFavorite(quote, book) {
    const existing = favMap[quote.id]
    try {
      if (existing) {
        await lifeRecordsApi.delete(existing)
        setFavMap(prev => { const next = { ...prev }; delete next[quote.id]; return next })
        showToast('已取消收藏', 'success')
      } else {
        const row = await lifeRecordsApi.add({
          date: todayStr(),
          type: FAV_TYPE,
          content: `《${book.title}》${quote.type}：${quote.content}`,
          tags: [FAV_TAG, book.title, quoteTag(quote.id)],
          favorited: true,
          created_at: Date.now(),
        })
        if (row?.id) setFavMap(prev => ({ ...prev, [quote.id]: row.id }))
        showToast('已收藏到生活笔记', 'success')
      }
    } catch (e) {
      showToast('操作失败，请重试', 'error')
    }
  }

  // ── 书详情视图 ──
  if (selectedBook) {
    const sortedQuotes = [...selectedBook.quotes].sort((a, b) => b.likes - a.likes)
    return (
      <div className="animate-fade-in pb-24 px-4">
        <button
          onClick={() => setSelectedBook(null)}
          className="inline-flex items-center gap-1 py-3 text-sm text-primary-600 btn-press"
        >
          <Icon name="chevronLeft" size={16} /> 返回书架
        </button>

        <Card className="p-4">
          <div className="flex gap-4">
            <div className={`w-16 h-24 rounded-xl bg-gradient-to-br ${selectedBook.cover} flex items-center justify-center text-white flex-shrink-0 shadow`}>
              <Icon name="bookOpen" size={26} />
            </div>
            <div className="flex-1 min-w-0">
              <h2 className="text-lg font-bold text-slate-800">{selectedBook.title}</h2>
              <p className="text-xs text-slate-400 mt-1">{selectedBook.author}</p>
              {selectedBook.rating > 0 && (
                <p className="text-xs text-amber-600 mt-2 inline-flex items-center gap-1">
                  <Icon name="star" size={13} fill="currentColor" />
                  {selectedBook.rating} · {selectedBook.ratingCount} 人评分
                </p>
              )}
              <p className="text-[11px] text-slate-400 mt-1.5">{selectedBook.readers || '—'} 人读过</p>
            </div>
          </div>
          {selectedBook.intro && (
            <p className="text-xs text-slate-500 mt-3 leading-relaxed">{selectedBook.intro}</p>
          )}
          {selectedBook.sourceUrl && (
            <a
              href={selectedBook.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex items-center gap-1 text-xs text-sky-600 btn-press"
            >
              在微信读书中查看 <Icon name="externalLink" size={12} />
            </a>
          )}
        </Card>

        <div className="mt-5">
          <SectionHeader title={`优质划线 · ${sortedQuotes.length} 条`} icon="sparkles" />
          <div className="space-y-3">
            {sortedQuotes.length === 0 ? (
              <Card><EmptyState icon="penLine" title="暂无划线" /></Card>
            ) : (
              sortedQuotes.map(q => (
                <QuoteCard
                  key={q.id}
                  quote={q}
                  book={selectedBook}
                  favId={favMap[q.id]}
                  onToggleFav={toggleFavorite}
                />
              ))
            )}
          </div>
        </div>
      </div>
    )
  }

  // ── 列表视图（书架 / 全部划线 / 我的收藏）──
  return (
    <div className="animate-fade-in pb-24">
      {/* 搜索 + 视图切换 */}
      <div className="px-4 mt-4 space-y-3">
        <div className="relative">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-primary-400" />
          <input
            value={keyword}
            onChange={e => setKeyword(e.target.value)}
            placeholder="搜书名、作者或划线内容"
            className="w-full pl-9 pr-3 py-2.5 text-sm bg-primary-50/50 border border-primary-200/60 rounded-xl text-primary-900 placeholder:text-primary-400 focus:outline-none focus:border-primary-400 focus:bg-white focus:ring-2 focus:ring-primary-500/15 transition"
          />
        </div>
        <ChipGroup
          items={[
            { value: 'books', label: '书架' },
            { value: 'all', label: '全部划线' },
            { value: 'fav', label: '我的收藏' },
          ]}
          value={view}
          onChange={setView}
          color="primary"
        />
        <ChipGroup items={BOOK_CATEGORIES} value={category} onChange={setCategory} color="emerald" />
      </div>

      {/* 书架 */}
      {view === 'books' && (
        <div className="px-4 mt-4">
          <SectionHeader title={`书单 · ${filteredBooks.length} 本`} icon="bookCopy" />
          {filteredBooks.length === 0 ? (
            <Card><EmptyState icon="search" title="没有找到相关书籍" description="换个关键词试试" /></Card>
          ) : (
            <div className="space-y-3">
              {filteredBooks.map(b => (
                <BookCard key={b.id} book={b} onOpen={() => setSelectedBook(b)} />
              ))}
            </div>
          )}
        </div>
      )}

      {/* 全部划线 / 我的收藏 */}
      {view !== 'books' && (
        <div className="px-4 mt-4">
          <SectionHeader
            title={view === 'fav' ? `我的收藏 · ${flatQuotes.length} 条` : `全部划线 · ${flatQuotes.length} 条`}
            icon={view === 'fav' ? 'star' : 'sparkles'}
          />
          {flatQuotes.length === 0 ? (
            <Card>
              <EmptyState
                icon={view === 'fav' ? 'star' : 'penLine'}
                title={view === 'fav' ? '还没有收藏' : '暂无划线'}
                description={view === 'fav' ? '在划线卡片点「收藏」即可加入' : '换个关键词试试'}
              />
            </Card>
          ) : (
            <div className="space-y-3">
              {flatQuotes.map(({ quote, book }) => (
                <div key={quote.id}>
                  <p className="text-[11px] text-slate-400 mb-1.5 inline-flex items-center gap-1">
                    <Icon name="bookOpen" size={11} /> 《{book.title}》
                  </p>
                  <QuoteCard
                    quote={quote}
                    book={book}
                    favId={favMap[quote.id]}
                    onToggleFav={toggleFavorite}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
