// 微信读书 · 优质划线汇总（静态种子数据）
// 结构：书 → 划线 两层。点赞数降序展示，type 标注内容类型，sourceUrl 可跳转原文。
// 说明：以下为示例种子数据（公版精华语句），供页面开发/展示使用。
// 真实数据请运行 scripts/crawl-weread.mjs 抓取后，按同样结构替换本文件。

const weread = (keyword) => `https://weread.qq.com/web/search/books?keyword=${encodeURIComponent(keyword)}`

export const BOOK_NOTES = [
  {
    id: 'book-001',
    title: '被讨厌的勇气',
    author: '岸见一郎 / 古贺史健',
    category: '心理',
    cover: 'from-sky-400 to-indigo-500',
    rating: 8.5,
    ratingCount: '23.4万',
    readers: '186万',
    sourceUrl: weread('被讨厌的勇气'),
    intro: '用对话体讲透阿德勒心理学：一切烦恼都来自人际关系，而自由就是被别人讨厌。',
    quotes: [
      { id: 'q-001-1', content: '所谓的自由，就是被别人讨厌。', type: '划线', likes: 38210, page: '第 3 章', sourceUrl: weread('被讨厌的勇气') },
      { id: 'q-001-2', content: '一切烦恼都来自人际关系。', type: '划线', likes: 29604, page: '第 2 章', sourceUrl: weread('被讨厌的勇气') },
      { id: 'q-001-3', content: '所谓的"自我"，是你自己不断选择的结果，而不是与生俱来的东西。', type: '想法', likes: 15382, page: '第 4 章', sourceUrl: weread('被讨厌的勇气') },
      { id: 'q-001-4', content: '人生不是与他人的比赛，只要自己不断前进即可。', type: '书评', likes: 9877, page: '引言', sourceUrl: weread('被讨厌的勇气') },
    ],
  },
  {
    id: 'book-002',
    title: '认知觉醒',
    author: '周岭',
    category: '成长',
    cover: 'from-emerald-400 to-teal-500',
    rating: 8.3,
    ratingCount: '15.8万',
    readers: '142万',
    sourceUrl: weread('认知觉醒'),
    intro: '开启自我改变的原动力：大脑的机制、元认知、专注力，一篇讲透"知道却做不到"。',
    quotes: [
      { id: 'q-002-1', content: '真正的成长不在于自己懂得了多少道理，而在于自己改变了多少。', type: '划线', likes: 24518, page: '第 1 章', sourceUrl: weread('认知觉醒') },
      { id: 'q-002-2', content: '人与人之间的根本差异是认知能力上的差异。', type: '划线', likes: 17204, page: '前言', sourceUrl: weread('认知觉醒') },
      { id: 'q-002-3', content: '耐心不是毅力带来的结果，而是具有长远目光的结果。', type: '想法', likes: 11290, page: '第 2 章', sourceUrl: weread('认知觉醒') },
      { id: 'q-002-4', content: '每天冥想十分钟，元认知能力会明显提升。', type: '书评', likes: 6643, page: '第 5 章', sourceUrl: weread('认知觉醒') },
    ],
  },
  {
    id: 'book-003',
    title: '原则',
    author: '瑞·达利欧',
    category: '商业',
    cover: 'from-amber-400 to-orange-500',
    rating: 8.7,
    ratingCount: '11.2万',
    readers: '98万',
    sourceUrl: weread('原则'),
    intro: '桥水基金创始人把生活与工作的原则写成公式：痛苦 + 反思 = 进步。',
    quotes: [
      { id: 'q-003-1', content: '痛苦 + 反思 = 进步。', type: '划线', likes: 41285, page: '第 1 章', sourceUrl: weread('原则') },
      { id: 'q-003-2', content: '如果你不反思，你就是在重复同样的错误。', type: '划线', likes: 18732, page: '第 2 章', sourceUrl: weread('原则') },
      { id: 'q-003-3', content: '做到了"极度透明"，很多问题反而变得简单。', type: '想法', likes: 9216, page: '第 3 章', sourceUrl: weread('原则') },
      { id: 'q-003-4', content: '用系统的眼光看待问题，把自己当成一台机器去迭代。', type: '书评', likes: 7304, page: '第 1 章', sourceUrl: weread('原则') },
    ],
  },
  {
    id: 'book-004',
    title: '活着',
    author: '余华',
    category: '文学',
    cover: 'from-rose-400 to-pink-500',
    rating: 9.1,
    ratingCount: '48.6万',
    readers: '356万',
    sourceUrl: weread('活着'),
    intro: '福贵一生的苦难与坚韧。人是为了活着本身而活着，而不是为了活着之外的任何事物。',
    quotes: [
      { id: 'q-004-1', content: '人是为了活着本身而活着，而不是为了活着之外的任何事物所活着。', type: '划线', likes: 68920, page: '前言', sourceUrl: weread('活着') },
      { id: 'q-004-2', content: '活着，在我们中国的语言里充满了力量。', type: '划线', likes: 33571, page: '前言', sourceUrl: weread('活着') },
      { id: 'q-004-3', content: '做人还是平常点好，争这个争那个，争来争去赔了自己的命。', type: '想法', likes: 21980, page: '正文', sourceUrl: weread('活着') },
      { id: 'q-004-4', content: '这辈子想起来也是很快就过来了，过得平平常常。', type: '书评', likes: 12475, page: '正文', sourceUrl: weread('活着') },
    ],
  },
  {
    id: 'book-005',
    title: '人类简史',
    author: '尤瓦尔·赫拉利',
    category: '人文',
    cover: 'from-violet-400 to-purple-500',
    rating: 8.8,
    ratingCount: '19.3万',
    readers: '168万',
    sourceUrl: weread('人类简史'),
    intro: '从认知革命到科学革命，重新理解智人如何统治地球：虚构故事的能力是关键。',
    quotes: [
      { id: 'q-005-1', content: '人类之所以能大规模灵活合作，是因为我们都能相信虚构的故事。', type: '划线', likes: 30116, page: '第 2 章', sourceUrl: weread('人类简史') },
      { id: 'q-005-2', content: '金钱是人类发明的最成功、最通用的互信系统。', type: '划线', likes: 18904, page: '第 5 章', sourceUrl: weread('人类简史') },
      { id: 'q-005-3', content: '农业革命是一场陷阱：小麦驯化了人类，而非人类驯化了小麦。', type: '想法', likes: 15620, page: '第 3 章', sourceUrl: weread('人类简史') },
      { id: 'q-005-4', content: '知识如果不能转化为力量，就只是负担。', type: '书评', likes: 8103, page: '第 8 章', sourceUrl: weread('人类简史') },
    ],
  },
  {
    id: 'book-006',
    title: '非暴力沟通',
    author: '马歇尔·卢森堡',
    category: '心理',
    cover: 'from-teal-400 to-cyan-500',
    rating: 8.2,
    ratingCount: '9.7万',
    readers: '87万',
    sourceUrl: weread('非暴力沟通'),
    intro: '观察、感受、需要、请求——四步法让沟通从指责变成连接。',
    quotes: [
      { id: 'q-006-1', content: '不带评判地观察，是沟通的第一步。', type: '划线', likes: 17480, page: '第 2 章', sourceUrl: weread('非暴力沟通') },
      { id: 'q-006-2', content: '我们的感受，源于我们自己的需要，而不是别人的行为。', type: '划线', likes: 14012, page: '第 3 章', sourceUrl: weread('非暴力沟通') },
      { id: 'q-006-3', content: '一旦人们说出自己的需要，就离找到满足需要的方法更近了一步。', type: '想法', likes: 8906, page: '第 4 章', sourceUrl: weread('非暴力沟通') },
      { id: 'q-006-4', content: '用"我"开头的句子表达，能极大减少对方的防御心理。', type: '书评', likes: 5421, page: '第 5 章', sourceUrl: weread('非暴力沟通') },
    ],
  },
]

export const BOOK_CATEGORIES = ['全部', ...Array.from(new Set(BOOK_NOTES.map(b => b.category)))]
