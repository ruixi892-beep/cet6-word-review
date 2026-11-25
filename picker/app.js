(() => {
  'use strict';

  let papers = [];
  const byId = new Map();
  let years = [];
  let sessions = [];
  const {normalize, lookup, schedule, bucket, queue} = window.Study;
  const shell = document.querySelector('#shell');
  const notice = document.querySelector('#notice');
  const restore = document.querySelector('#restore');
  const storageKey = 'cet6-pickwords-v1';
  const statusLabels = {all: '全部', new: '新词', due: '到期', learning: '学习中', mastered: '已熟悉'};
  const navs = [['library', '真题库', 'book'], ['bank', '生词本', 'bookmark'], ['review', '复习', 'layers']];
  const icons = {
    brand: '<path d="M5 5h13a1 1 0 0 1 1 1v13H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/><path d="M4 16a2 2 0 0 1 2-2h13M9 8h6m-6 3h5"/>',
    book: '<path d="M3 5c3-1 6 0 9 2 3-2 6-3 9-2v13c-3-1-6 0-9 2-3-2-6-3-9-2zM12 7v13"/>',
    bookmark: '<path d="M6 4h12v16l-6-3.5L6 20z"/>', layers: '<path d="m3 8 9-5 9 5-9 5zM4 12l8 5 8-5M4 16l8 5 8-5"/>',
    chevron: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>',
    arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>', file: '<path d="M6 3h8l5 5v13H6zM14 3v6h5M9 13h7m-7 4h7"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7v5l3 2"/>',
    download: '<path d="M12 3v12m-4-4 4 4 4-4M5 16v4h14v-4"/>',
    external: '<path d="M13 4h7v7m0-7-9 9M10 5H5v14h14v-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="m5 12 4 4L19 6"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>',
    search: '<circle cx="10" cy="10" r="5.5"/><path d="m14 14 5 5"/>',
    sound: '<path d="M4 9h4l4-4v14l-4-4H4zM16 9a4 4 0 0 1 0 6m2-8a7 7 0 0 1 0 10"/>',
    edit: '<path d="m13 6 5 5M5 15l-1 5 5-1L20 8l-4-4z"/>', trash: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>',
    help: '<circle cx="12" cy="12" r="8"/><path d="M10 9a2 2 0 1 1 3 2c-1 .5-1 1-1 2m0 2.5v.1"/>',
    cloud: '<path d="M6.5 17H18a3.5 3.5 0 0 0 .5-7 6 6 0 0 0-11-1.5A4.3 4.3 0 0 0 6.5 17Z"/>',
  };
  const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[char]));
  const wordsPattern = () => /[A-Za-z]+(?:[’'‐‑-][A-Za-z]+)*/g;
  const validWord = /^[a-z][a-z' -]{0,78}[a-z]$|^[a-z]$/;
  const validPaperId = /^20\d{2}-(?:0[1-9]|1[0-2])-(?:[123]|combined)$/;
  const own = (object, key) => Object.hasOwn(object, key);

  let storageAvailable = true;
  let data = load();
  let route = 'library';
  let current = null;
  let activeWord = null;
  let anchor = null;
  let selectedYear = '';
  let selectedMonth = '';
  let visibleLimit = 9;
  let bankFilter = 'all';
  let bankSearch = '';
  let flash = null;
  let noticeTimer;
  let focusToken = null;
  let corrections = new Map();
  const bridge = PickerSync.create({onPapers: setPapers, onStatus: refreshSync, snapshot: cloudSnapshot, apply: applyCloud, clean: cleanCloud});

  function setPapers(items) {
    papers = items;
    byId.clear();
    for (const paper of papers) byId.set(paper.id, paper);
    years = [...new Set(items.map(paper => paper.session.slice(0, 4)))];
    sessions = [...new Set(items.map(paper => paper.session.slice(5)))].sort();
    navigate(false);
  }

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '{}');
      return {cards: saved.cards || {}, places: saved.places || {}, removed: saved.removed || {}, recent: saved.recent || '', recentUpdated: saved.recentUpdated || 0, scale: saved.scale || 19};
    } catch {
      storageAvailable = false;
      return {cards: {}, places: {}, removed: {}, recent: '', recentUpdated: 0, scale: 19};
    }
  }

  function persist(push = true) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(data));
      storageAvailable = true;
    } catch {
      storageAvailable = false;
      say('浏览器无法写入本地数据，请先导出备份。');
    }
    if (push) bridge.schedule();
  }

  function say(message) {
    clearTimeout(noticeTimer);
    notice.textContent = message;
    noticeTimer = setTimeout(() => { notice.textContent = ''; }, 3100);
  }

  function dashTitle(paper) {
    const [year, month] = paper.session.split('-');
    return `${year} 年 ${Number(month)} 月`;
  }
  const here = paper => `#paper/${paper.id}`;
  const paperLabel = paper => `${dashTitle(paper)} · ${paper.edition}`;
  const cards = () => Object.values(data.cards);
  const findCard = word => own(data.cards, word) ? data.cards[word] : null;
  const total = () => cards().filter(card => ['due', 'new'].includes(bucket(card))).length;
  const badgeCount = count => count > 99 ? '99+' : count;
  const iconButton = (name, label, attrs) => `<button type="button" class="iconbutton" aria-label="${label}" title="${label}" ${attrs}>${icon(name)}</button>`;
  const sectionNow = () => current.paper.sections[current.section];
  const pageNow = () => sectionNow().pages[current.index];

  function navigate(rememberPosition = true) {
    const hash = location.hash.slice(1);
    const paper = hash.startsWith('paper/') ? byId.get(hash.slice(6)) : null;
    current = null;
    activeWord = null;
    focusToken = null;
    route = paper ? 'paper' : ['bank', 'review'].includes(hash) ? hash : 'library';
    if (paper) {
      const place = anchor?.paper === paper.id ? anchor : data.places[paper.id];
      const reading = paper.sections.findIndex(section => section.title === '阅读');
      const section = paper.sections[place?.section] ? place.section : Math.max(0, reading);
      const index = paper.sections[section]?.pages[place?.index] ? place.index : 0;
      current = {paper, section, index};
      if (rememberPosition) remember();
    }
    if (route !== 'review') flash = null;
    render();
    window.scrollTo(0, 0);
    if (route === 'paper' && anchor?.paper === paper.id) {
      const {word, context, paragraph, offset} = anchor;
      anchor = null;
      const tokens = [...shell.querySelectorAll('.word')];
      const exact = tokens.find(item => Number(item.dataset.paragraph) === paragraph && Number(item.dataset.offset) === offset && normalize(item.textContent) === normalize(word));
      const button = exact || tokens.find(item => {
        const block = item.closest('p')?.textContent || '';
        return normalize(item.textContent) === normalize(word) && (!context || block.includes(context));
      }) || tokens.find(item => normalize(item.textContent) === normalize(word));
      if (button) {
        button.scrollIntoView({block: 'center'});
        openWord(button);
      }
    }
  }

  function remember() {
    const position = data.places[current.paper.id];
    if (position?.section === current.section && position?.index === current.index && data.recent === current.paper.id) return;
    const updated = Date.now();
    if (position?.section !== current.section || position?.index !== current.index) {
      data.places[current.paper.id] = {section: current.section, index: current.index, updated};
    }
    data.recent = current.paper.id;
    data.recentUpdated = updated;
    persist();
  }

  function render() {
    const established = route === 'paper' ? 'library' : route;
    const due = total();
    const crumb = route === 'paper'
      ? `<a href="#library">真题库</a>${icon('chevron')}<strong>${escape(paperLabel(current.paper))}</strong>`
      : `<span>学习台</span>${icon('chevron')}<strong>${navs.find(([id]) => id === route)[1]}</strong>`;
    const main = {library: libraryView, paper: readerView, bank: bankView, review: reviewView}[route]();
    shell.innerHTML = `<div class="layout"><aside class="rail" aria-label="学习台导航">
        <a class="brand" href="#library"><span class="brandmark">${icon('brand')}</span><span><strong>六级拾词</strong><small>CET–6 WORKBENCH</small></span></a>
        <nav class="nav">${navs.map(([id, title, mark]) => `<a href="#${id}" ${established === id ? 'aria-current="page"' : ''}>${icon(mark)}<span>${title}</span>${id === 'review' && due ? `<b class="nav-count" aria-hidden="true">${badgeCount(due)}</b>` : ''}</a>`).join('')}</nav>
        <div class="railfoot"><a class="quiet" href="../">${icon('book')}词频手册</a><button type="button" data-action="backup">${icon('download')}数据备份</button><span class="offline"><b></b>${storageAvailable ? '进度保存在本机' : '本地存储不可用'}</span></div>
      </aside><div><header class="topbar"><div class="crumb">${crumb}</div><div class="top-actions"><div class="topnote">${icon('bookmark')}<span id="saved-count">${cards().length} 个生词</span></div><button class="cloud-button" data-action="cloud">${icon('cloud')}<span data-sync-label></span></button></div></header>
      <main id="main" tabindex="-1" class="content">${main}</main></div></div>`;
    document.title = `${route === 'paper' ? paperLabel(current.paper) : navs.find(([id]) => id === route)[1]} · 六级拾词`;
    refreshSync();
  }

  function paperTiles() {
    const matched = papers.filter(paper => (!selectedYear || paper.session.startsWith(selectedYear)) && (!selectedMonth || paper.session.endsWith(selectedMonth)));
    if (!matched.length) return '<div class="empty"><h2>这个考期没有试卷</h2><p>可以换一年或月份。</p></div>';
    return `<p class="result-count">${matched.length} 份试卷</p><div class="paper-grid">${matched.slice(0, visibleLimit).map(paper => `
      <a class="paper-tile" href="${here(paper)}"><span><strong>${escape(dashTitle(paper))}</strong><small>${paper.edition}${own(data.places, paper.id) ? ' <span>· 读过</span>' : ''}${paper.format === 'jpg' ? ' <span>· 扫描卷</span>' : ''}</small></span>${icon('arrow')}</a>`).join('')}
      </div>${matched.length > visibleLimit ? `<button class="button more" data-action="more">显示更多试卷 ${icon('chevron')}</button>` : ''}`;
  }

  function libraryView() {
    const recent = byId.get(data.recent);
    const collection = cards();
    const toReview = collection.filter(card => ['due', 'new'].includes(bucket(card))).length;
    const span = years.length ? `${years.at(-1)}—${years[0]}` : '';
    return `<section class="hero" aria-labelledby="intro"><div class="hero-copy"><span class="eyebrow">CET–6 · 真题词汇工作台</span>
      <h1 id="intro">在真题里<br><span>拾起生词。</span></h1><p>点词查义，把遇到的词带进复习。</p>
      ${recent ? `<a class="button primary" href="${here(recent)}" title="${escape(paperLabel(recent))}">继续阅读 ${icon('arrow')}</a>` : papers.length ? `<a class="button primary" href="#paper-catalog" data-action="catalog">挑一套真题 ${icon('arrow')}</a>` : `<button class="button primary" type="button" data-action="cloud">连接 GitHub 真题库 ${icon('arrow')}</button>`}</div>
      <div class="hero-art" aria-hidden="true"><div class="mini-back"></div><div class="mini"><div class="mini-head">CET–6 / 2026.06</div><div class="mini-word">cultivate</div><div class="mini-lines"></div><div class="mini-stamp">${icon('check')}</div></div></div></section>
      <div class="meter-row"><a class="meter" href="#paper-catalog" data-action="catalog">${icon('file')}<span>已收录真题</span><strong>${papers.length || 53}</strong></a><a class="meter" href="#bank">${icon('bookmark')}<span>已收生词</span><strong>${collection.length}</strong></a><a class="meter" href="#review">${icon('clock')}<span>等待复习</span><strong>${toReview}</strong></a></div>
      ${!papers.length ? `<section id="paper-catalog" tabindex="-1" class="locked"><div>${icon('book')}<div><h2>历年真题</h2><p>2017—2026 年 · 21 个考期。连接你的私有 GitHub 仓库后，即可读取卷面和同步进度。</p><p class="sync-message" data-sync-status role="status"></p></div></div><button type="button" class="button" data-action="cloud">连接真题库</button></section>` : `
      <section id="paper-catalog" tabindex="-1" aria-labelledby="catalog-title"><div class="section-head"><div><h2 id="catalog-title">历年真题</h2><p>${span} 年 · ${new Set(papers.map(paper => paper.session)).size} 个考期</p></div><div class="filters">
      <select id="year-filter" aria-label="筛选年份"><option value="">全部年份</option>${years.map(year => `<option ${year === selectedYear ? 'selected' : ''} value="${year}">${year} 年</option>`).join('')}</select>
      <select id="month-filter" aria-label="筛选月份"><option value="">全部月份</option>${sessions.map(month => `<option ${month === selectedMonth ? 'selected' : ''} value="${month}">${Number(month)} 月</option>`).join('')}</select></div></div><div id="paper-tiles">${paperTiles()}</div></section>`}`;
  }

  function tokenize(text, index) {
    let end = 0;
    let output = '';
    for (const match of text.matchAll(wordsPattern())) {
      const word = match[0];
      const saved = corrections.get(`${index}/${match.index}`) || findCard(lookup(word).word);
      output += escape(text.slice(end, match.index)) + `<button type="button" class="word${saved ? ' is-saved' : ''}" lang="en" tabindex="-1" data-offset="${match.index}" data-paragraph="${index}">${escape(word)}</button>`;
      end = match.index + word.length;
    }
    return output + escape(text.slice(end));
  }

  function readerView() {
    const {paper, section, index} = current;
    if (!paper.sections.length) return `<div class="empty"><h2>暂无可点读文字</h2><button class="button" data-action="original">查看原卷</button></div>`;
    corrections = new Map(cards().filter(card => card.paper === paper.id && card.section === section && card.index === index
      && card.paragraph != null && lookup(card.surface || card.word).word !== card.word).map(card => [`${card.paragraph}/${card.offset}`, card]));
    const [physical, blocks] = pageNow();
    const displayName = paper.format === 'jpg' ? '扫描段' : '原卷页';
    const pageButton = (delta, mark, title) => `<button type="button" class="button" data-action="page" data-delta="${delta}" ${index + delta < 0 || index + delta >= sectionNow().pages.length ? 'disabled' : ''}>${delta < 0 ? icon(mark) : ''}${title}${delta > 0 ? icon(mark) : ''}</button>`;
    return `<div class="reader-heading"><div><span class="eyebrow">CET–6 / ${escape(paper.session)}</span><h1>${escape(paperLabel(paper))}</h1></div><div class="actions"><button class="button" data-action="original">${icon('external')}查看原卷</button></div></div>
      <div class="section-tabs" aria-label="切换试卷部分">${paper.sections.map((s, i) => `<button type="button" data-action="section" data-index="${i}" aria-pressed="${i === section}">${s.title}${paper.sections.filter(x => x.title === s.title).length > 1 ? ` ${paper.sections.slice(0, i + 1).filter(x => x.title === s.title).length}` : ''}</button>`).join('')}</div>
      ${paper.ocr ? `<p class="ocr-note">这套卷含 OCR 识别页。遇到断字或错字，可打开原卷核对。</p>` : ''}
      <div class="reader-grid"><section class="reader-paper" aria-label="试卷正文"><div class="reader-toolbar"><span>${sectionNow().title} · ${displayName} ${physical} / ${paper.pages}</span><div class="actions"><select id="jump-page" aria-label="跳到本节页" ${sectionNow().pages.length < 2 ? 'disabled' : ''}>${sectionNow().pages.map((_, i) => `<option value="${i}" ${i === index ? 'selected' : ''}>本节第 ${i + 1} 页</option>`).join('')}</select><button class="button" data-action="font" data-delta="-1" aria-label="缩小正文">A−</button><button class="button" data-action="font" data-delta="1" aria-label="放大正文">A+</button></div></div>
      <article class="article" lang="en" tabindex="0" aria-label="试卷正文，按右方向键选词，回车查义" style="font-size:${data.scale}px">${blocks.map((block, i) => `<p lang="${/[\u4e00-\u9fff]/.test(block.slice(0, 15)) ? 'zh-CN' : 'en'}" class="${/^(?:Part\s+.{1,62}|Section [A-C]|Passage (?:One|Two)|Questions? .{1,80})$/.test(block) ? 'article-heading' : ''}">${tokenize(block, i)}</p>`).join('')}</article>
      <div class="reader-foot">${pageButton(-1, 'back', '上一页')}<span>本节第 ${index + 1} / ${sectionNow().pages.length} 页</span>${pageButton(1, 'chevron', '下一页')}</div></section>
      <button class="shade" type="button" aria-label="关闭释义" data-action="closeWord" tabindex="-1"></button><aside class="glossary" id="glossary" aria-label="单词释义"><div class="glossary-inner">${glossary()}</div></aside></div>`;
  }

  function glossary() {
    const title = `<div class="panel-cap"><span>${icon('book')}随读词典</span>${activeWord ? iconButton('close', '关闭释义', 'data-action="closeWord"') : ''}</div>`;
    const form = `<form id="lookup-form"><div class="lookup-form"><input name="word" maxlength="80" aria-label="手动查词" placeholder="输入英文单词或短语" autocomplete="off" spellcheck="false"><button class="button" type="submit">查词</button></div>${activeWord?.context && current.paper.ocr && !activeWord.definition ? '<label class="tiny"><input type="checkbox" name="correction" value="yes"> 用作当前原句的词形校正</label>' : ''}</form>`;
    if (!activeWord) return `${title}<p class="guide muted">点一下试卷里的英文词，看释义、听发音或存入生词本。</p>${form}`;
    const item = activeWord;
    const saved = findCard(item.word);
    const pronunciation = item.phonetic ? `<div class="phonetic">/${escape(item.phonetic)}/</div>` : '';
    const origin = item.context ? sample(item.context, item.surface, item.paper) : '';
    return `${title}<div class="word-title"><h2 lang="en">${escape(item.word)}</h2>${iconButton('sound', '播放发音', 'data-action="speak"')}</div>${pronunciation}
      ${normalize(item.surface) !== item.word ? `<p class="tiny">卷面词形 · ${escape(item.surface)}</p>` : ''}
      <p class="meaning">${escape(saved?.definition || item.definition || '离线词典未收录。可核对拼写，或填写释义后加入。')}</p>
      ${item.variantDefinition ? `<details class="variant"><summary>卷面词形的释义</summary><p class="meaning">${escape(item.variantDefinition)}</p></details>` : ''}${origin}
      ${saved ? `<button class="button save saved" type="button" disabled>${icon('check')}已在生词本</button>` : `<button class="button redbutton save" type="button" data-action="saveWord">${icon('plus')}加入生词本</button>`}${form}`;
  }

  function sample(context, surface, id) {
    if (!context) return '';
    const needle = surface?.toLowerCase();
    const pos = needle ? context.toLowerCase().indexOf(needle) : -1;
    const body = pos < 0 ? escape(context) : `${escape(context.slice(0, pos))}<mark>${escape(context.slice(pos, pos + needle.length))}</mark>${escape(context.slice(pos + needle.length))}`;
    return `<blockquote class="sample" lang="en">${body}${byId.has(id) ? `<small lang="zh-CN">${paperLabel(byId.get(id))}</small>` : ''}</blockquote>`;
  }

  function sentenceAt(text, offset) {
    if (typeof Intl.Segmenter === 'function') {
      const span = new Intl.Segmenter('en', {granularity: 'sentence'}).segment(text).containing(offset)?.segment.trim();
      if (span && span.length <= 460) return span;
    }
    const left = Math.max(0, offset - 155);
    const end = Math.min(text.length, offset + 190);
    return `${left ? '…' : ''}${text.slice(left, end).trim()}${end < text.length ? '…' : ''}`;
  }

  function openWord(button) {
    const surface = button.textContent;
    const paragraph = Number(button.dataset.paragraph);
    const offset = Number(button.dataset.offset);
    const context = sentenceAt(pageNow()[1][paragraph], offset);
    const entry = corrections.get(`${paragraph}/${offset}`) || lookup(surface);
    activeWord = {...entry, surface, context, paper: current.paper.id, section: current.section, index: current.index, paragraph, offset};
    focusToken?.classList.remove('is-active');
    focusToken = button;
    focusToken.classList.add('is-active');
    paintGlossary();
    if (matchMedia('(max-width: 630px)').matches) shell.querySelector('[data-action="closeWord"].iconbutton')?.focus();
  }

  function paintGlossary() {
    const panel = shell.querySelector('#glossary');
    if (!panel) return;
    panel.querySelector('.glossary-inner').innerHTML = glossary();
    panel.classList.toggle('has-word', Boolean(activeWord));
    shell.querySelector('.shade').classList.toggle('active', Boolean(activeWord));
  }

  function refreshCounts() {
    shell.querySelector('#saved-count').textContent = `${cards().length} 个生词`;
    const reviewLink = shell.querySelector('.nav a[href="#review"]');
    const badge = reviewLink.querySelector('.nav-count');
    const ready = total();
    if (badge && !ready) badge.remove();
    else if (badge) badge.textContent = badgeCount(ready);
    else if (ready) reviewLink.insertAdjacentHTML('beforeend', `<b class="nav-count" aria-hidden="true">${badgeCount(ready)}</b>`);
  }

  function closeWord() {
    activeWord = null;
    focusToken?.classList.remove('is-active');
    focusToken?.focus({preventScroll: true});
    focusToken = null;
    paintGlossary();
  }

  function addWord(item, definition) {
    if (!findCard(item.word)) {
      const now = Date.now();
      const updated = Math.max(now, (own(data.removed, item.word) ? data.removed[item.word] : 0) + 1);
      delete data.removed[item.word];
      data.cards[item.word] = {...item, definition, created: now, updated, due: now, interval: 0, streak: 0, times: 0, lapses: 0};
      if (item.paper && lookup(item.surface).word !== item.word) {
        corrections.set(`${item.paragraph}/${item.offset}`, data.cards[item.word]);
        focusToken?.classList.add('is-saved');
      }
      persist();
      refreshCounts();
      for (const token of shell.querySelectorAll('.word')) {
        if (lookup(token.textContent).word === item.word) token.classList.add('is-saved');
      }
      paintGlossary();
      if (matchMedia('(max-width: 630px)').matches) shell.querySelector('[data-action="closeWord"].iconbutton')?.focus();
      say(`已加入生词本 · ${item.word}`);
    }
  }

  function bankRows() {
    const filter = bankSearch.toLowerCase().trim();
    const found = cards().filter(card => (bankFilter === 'all' || bankFilter === bucket(card)) && `${card.word} ${card.definition} ${card.surface || ''}`.toLowerCase().includes(filter)).sort((a, b) => b.created - a.created);
    if (!found.length) {
      const empty = !cards().length;
      return `<div class="empty">${icon('bookmark')}<h2>${empty ? '生词本还是空的' : '没有匹配的生词'}</h2><p>${empty ? '打开一套真题，点词并加入生词本。' : '试试其他关键词或筛选条件。'}</p>${empty ? '<a class="button" href="#library">去真题库</a>' : ''}</div>`;
    }
    return `<div class="bank-top"><span>单词</span><span>释义</span><span class="bank-status">状态</span><span>操作</span></div>${found.map(card => {
      const state = bucket(card);
      const word = escape(card.word);
      const short = card.definition.split('\n')[0].slice(0, 86);
      return `<div class="bank-row" data-word="${word}"><div><button class="quiet lemma" type="button" lang="en" data-action="cardDetail">${word}</button>${card.phonetic ? `<small class="phonetic">/${escape(card.phonetic)}/</small>` : ''}</div><div>${escape(short || '待补充')}</div><div class="bank-status"><span class="tag ${state}">${statusLabels[state]}</span></div><div class="actions">${byId.has(card.paper) ? iconButton('external', '回到真题原句', 'data-action="source"') : ''}${iconButton('edit', '编辑释义', 'data-action="edit"')}</div></div>`;
    }).join('')}`;
  }

  function bankView() {
    return `<div class="viewhead"><div><span class="eyebrow">WORD BANK</span><h1>生词本</h1><p>共 ${cards().length} 个词，点开查看释义和真题出处。</p></div><button class="button" data-action="backup">${icon('download')}数据备份</button></div>
      <div class="bank-controls"><div class="chips" aria-label="按状态筛选">${Object.entries(statusLabels).map(([id, label]) => `<button class="chip" type="button" data-action="filterBank" data-id="${id}" aria-pressed="${id === bankFilter}">${label}</button>`).join('')}</div><label class="search-field field">${icon('search')}<input type="search" id="bank-search" value="${escape(bankSearch)}" placeholder="搜索英文或释义" aria-label="搜索生词"></label></div><div class="bank-grid" id="bank-results">${bankRows()}</div>`;
  }

  function nextDate(card) {
    if (!card.times) return '加入下一轮学习';
    if (card.due <= Date.now()) return '现在可复习';
    return `下次复习 ${new Date(card.due).toLocaleString('zh-CN', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false})}`;
  }

  function reviewView() {
    const collection = cards();
    const pending = queue(collection);
    const top = `<div class="viewhead"><div><span class="eyebrow">REVIEW</span><h1>复习</h1><p>先在脑中想一遍词义，再翻卡。</p></div></div>`;
    let content;
    if (!flash) {
      const due = collection.filter(card => bucket(card) === 'due').length;
      const fresh = collection.filter(card => bucket(card) === 'new').length;
      const earliest = collection.filter(card => card.due > Date.now()).sort((a, b) => a.due - b.due)[0];
      content = `<div class="study-intro"><h2>${pending.length ? `${pending.length} 张` : collection.length ? '本轮已清空' : '等待第一张卡'}</h2>
        <p>${pending.length ? `${due} 个到期 · ${fresh} 个新词 · 每轮最多 20 个` : collection.length ? escape(earliest ? nextDate(earliest) : '复习状态已更新。') : '从真题收一个词，就能在这里开始。'}</p>
        ${pending.length ? `<button class="button redbutton" type="button" data-action="start">开始复习 ${icon('arrow')}</button>` : `<a class="button" href="#library">去读真题 ${icon('arrow')}</a>`}</div>`;
    } else if (!flash.words.length) {
      content = `<div class="study-intro"><h2>本轮完成</h2><p>复习了 ${flash.unique.size} 个词，下次复习时间已更新。</p><div class="actions">${pending.length ? '<button class="button redbutton" data-action="start">再学一轮</button>' : ''}<a class="button" href="#bank">回到生词本</a></div></div>`;
    } else {
      const card = findCard(flash.words[0]);
      const percent = (flash.unique.size / flash.initial) * 100;
      content = `<div class="study-progress"><div class="progressbar" aria-hidden="true"><span style="width:${percent}%"></span></div><span>已复习 ${flash.unique.size} / ${flash.initial}${flash.retried.has(card.word) ? ' · 再认' : ''}</span></div>
        <div class="flash-main"><div class="word-title"><h2 lang="en">${escape(card.word)}</h2>${iconButton('sound', '播放发音', 'data-action="speak"')}</div>${card.phonetic ? `<p class="phonetic">/${escape(card.phonetic)}/</p>` : ''}
        ${flash.revealed ? `<p class="meaning">${escape(card.definition || '待补充')}</p>${sample(card.context, card.surface, card.paper)}` : `<p class="tiny flash-hint">试着说出你记得的意思。</p>${card.context ? `<button class="quiet" type="button" data-action="hint">${icon('help')}${flash.hint ? '收起真题提示' : '看真题提示'}</button>${flash.hint ? sample(card.context, card.surface, card.paper) : ''}` : ''}`}</div>
        ${flash.revealed ? `<div class="review-buttons">${[['again', '忘了'], ['hard', '模糊'], ['known', '记得']].map(([id, label]) => {
          const gap = schedule(card, id).interval;
          return `<button class="button rating ${id}" data-action="rate" data-id="${id}">${label}<small>${gap >= 1 ? `${gap} 天后` : gap ? '12 小时后' : '10 分钟后'}</small></button>`;
        }).join('')}</div><small class="keyboard">键盘 1 / 2 / 3 评分</small>` : '<button class="button primary reveal" type="button" data-action="reveal">显示释义</button><small class="keyboard">空格翻卡</small>'}`;
    }
    return `<div class="study-wrap">${top}<section class="study-card" aria-label="复习卡片">${content}</section></div>`;
  }

  function reviewUpdate(action, rating) {
    if (action === 'start') {
      const words = queue(cards());
      if (!words.length) return;
      flash = {words, initial: words.length, unique: new Set(), retried: new Set(), revealed: false, hint: false};
    } else if (flash?.words.length) {
      if (action === 'reveal') flash.revealed = true;
      if (action === 'hint') flash.hint = !flash.hint;
      if (action === 'rate' && flash.revealed) {
        const word = flash.words.shift();
        const card = findCard(word);
        const reviewed = schedule(card, rating);
        data.cards[word] = {...reviewed, updated: Math.max(reviewed.updated, card.updated + 1)};
        persist();
        flash.unique.add(word);
        if (rating === 'again' && !flash.retried.has(word)) {
          flash.retried.add(word);
          flash.words.push(word);
        }
        flash.revealed = false;
        flash.hint = false;
      }
    }
    render();
    const control = action === 'reveal' ? '.rating' : action === 'hint' ? '[data-action="hint"]' : '.reveal';
    shell.querySelector(control)?.focus({preventScroll: true});
  }

  function speak(word) {
    if (!word) return;
    if (!('speechSynthesis' in window)) return say('当前浏览器未提供朗读。');
    const speech = new SpeechSynthesisUtterance(word);
    const voices = speechSynthesis.getVoices();
    speech.voice = voices.find(v => v.localService && /^en-US/i.test(v.lang)) || voices.find(v => v.localService && /^en/i.test(v.lang)) || null;
    speech.lang = speech.voice?.lang || 'en-US';
    speech.rate = .87;
    speech.onerror = event => { if (!['interrupted', 'canceled'].includes(event.error)) say('暂时无法朗读，请检查本机英文语音。'); };
    speechSynthesis.cancel();
    speechSynthesis.speak(speech);
  }

  function showDialog(markup) {
    document.querySelector('dialog')?.remove();
    const dialog = document.createElement('dialog');
    dialog.innerHTML = markup;
    dialog.setAttribute('aria-labelledby', 'dialog-title');
    document.body.append(dialog);
    dialog.addEventListener('close', () => dialog.remove(), {once: true});
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-close]')) dialog.close();
    });
    dialog.showModal();
    return dialog;
  }

  function detail(card, edit = false, adding = false) {
    if (edit || adding) {
      const dialog = showDialog(`<h2 id="dialog-title">${adding ? '添加' : '编辑'}释义 · <span lang="en">${escape(card.word)}</span></h2><form id="edit-form"><label class="field">释义<textarea name="definition" rows="4" required maxlength="1500">${escape(card.definition)}</textarea></label><div class="actions"><button class="button redbutton" type="submit">${adding ? '保存到生词本' : '保存释义'}</button><button class="button" type="button" data-close>取消</button></div></form>`);
      dialog.querySelector('form').addEventListener('submit', event => {
        event.preventDefault();
        const definition = new FormData(event.currentTarget).get('definition').trim();
        if (!definition) return;
        if (adding) addWord(card, definition);
        else {
          const latest = findCard(card.word) || card;
          data.cards[card.word] = {...latest, definition, updated: Math.max(Date.now(), latest.updated + 1)};
          persist();
          render();
          say('释义已更新');
        }
        dialog.close();
      });
      return;
    }
    const dialog = showDialog(`<div class="word-title"><h2 id="dialog-title" lang="en">${escape(card.word)}</h2>${iconButton('sound', '播放发音', 'data-card-sound')}</div><p class="phonetic">${card.phonetic ? `/${escape(card.phonetic)}/` : ''}</p><p class="meaning">${escape(card.definition || '待补充')}</p>${sample(card.context, card.surface, card.paper)}<p class="tiny">${escape(nextDate(card))}</p><div class="actions">${byId.has(card.paper) ? '<button class="button" data-card-source>回到原句</button>' : ''}<button class="button" data-card-edit>编辑释义</button><button class="quiet" data-card-delete>删除生词</button></div>`);
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-card-sound]')) speak(card.word);
      if (event.target.closest('[data-card-edit]')) detail(card, true);
      if (event.target.closest('[data-card-source]')) { dialog.close(); goToSource(card); }
      if (event.target.closest('[data-card-delete]')) {
        const confirm = showDialog(`<h2 id="dialog-title">删除 ${escape(card.word)}？</h2><p class="muted">这张卡片的复习记录也会删除。</p><div class="actions"><button class="button redbutton" data-confirm>删除</button><button class="button" data-close>取消</button></div>`);
        confirm.querySelector('[data-confirm]').addEventListener('click', () => {
          data.removed[card.word] = Math.max(Date.now(), (findCard(card.word)?.updated || card.updated) + 1);
          delete data.cards[card.word];
          persist();
          confirm.close();
          render();
          say('生词已删除');
        });
      }
    });
  }

  function goToSource(card) {
    if (!byId.has(card.paper)) return;
    anchor = {paper: card.paper, section: card.section, index: card.index, word: card.surface || card.word, context: card.context, paragraph: card.paragraph, offset: card.offset};
    location.hash = here(byId.get(card.paper));
  }

  function exportBackup() {
    const payload = {version: 1, ...data};
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {type: 'application/json'}));
    const link = document.createElement('a');
    const date = new Date();
    const stamp = new Intl.DateTimeFormat('sv-SE', {year: 'numeric', month: '2-digit', day: '2-digit'}).format(date);
    link.href = url;
    link.download = `六级拾词-备份-${stamp}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  function backup() {
    const dialog = showDialog(`<h2 id="dialog-title">数据备份</h2><p class="muted">备份包含生词、复习记录和阅读位置。导入时，冲突的卡片保留更新较晚的一张。</p><div class="actions"><button class="button primary" data-export>${icon('download')}导出备份</button><button class="button" data-import>导入备份</button><button class="quiet" data-close>关闭</button></div>`);
    dialog.querySelector('[data-export]').addEventListener('click', exportBackup);
    dialog.querySelector('[data-import]').addEventListener('click', () => { dialog.close(); restore.click(); });
  }

  function refreshSync() {
    const state = bridge.status();
    const labels = {off: '连接 GitHub', loading: '连接中', connected: '已连接', syncing: '同步中', error: '查看同步'};
    for (const item of shell.querySelectorAll('[data-sync-label]')) item.textContent = labels[state.phase];
    for (const item of document.querySelectorAll('[data-sync-status]')) {
      item.textContent = state.message || (state.phase === 'loading' ? '正在读取真题资料…' : '');
      item.dataset.state = state.phase;
    }
  }

  function cloudDialog() {
    const connected = bridge.connected();
    const dialog = showDialog(`<h2 id="dialog-title">${connected ? '私有真题与进度同步' : '连接私有真题库'}</h2>
      <p class="sync-message" data-sync-status role="status"></p>
      <p class="muted">每台设备连接一次。读取真题后，生词、复习记录和阅读位置会自动同步。</p>
      ${connected ? `<div class="actions"><button class="button primary" data-sync-now>立即同步</button><button class="button" data-sync-off>解除本机连接</button></div>` : ''}
      <form id="connect-form" class="connect-form"><label class="field">${connected ? '更换 GitHub 授权码' : 'GitHub 细粒度授权码'}<input type="password" name="token" placeholder="github_pat_…" maxlength="261" autocomplete="off" autocapitalize="none" spellcheck="false" required></label>
      <p class="tiny"><a class="sync-link" href="${escape(PickerSync.tokenLink)}" target="_blank" rel="noopener noreferrer">在 GitHub 生成授权码 ↗</a>。仓库只选择 <code>cet6-word-review-progress</code>，设置 <strong>Contents → Read and write</strong>。</p>
      <p class="tiny">授权码保存在当前浏览器。使用共享设备时，学完可解除本机连接。</p>
      <div class="actions"><button class="button redbutton" type="submit">验证并连接</button>${!connected && bridge.hasLegacy() ? '<button class="button" type="button" data-sync-reuse>沿用词频手册的授权</button>' : ''}<button class="quiet" type="button" data-close>关闭</button></div></form>`);
    refreshSync();
    let working = false;
    async function connect(renew) {
      if (working) return;
      working = true;
      try {
        const ok = await (renew ? bridge.reuse() : bridge.connect(dialog.querySelector('[name="token"]').value.trim()));
        if (ok && dialog.open) dialog.close();
      } catch (error) {
        const status = dialog.querySelector('[data-sync-status]');
        status.textContent = error.message;
        status.dataset.state = 'error';
      } finally { working = false; }
    }
    dialog.querySelector('form').addEventListener('submit', event => { event.preventDefault(); void connect(false); });
    dialog.querySelector('[data-sync-reuse]')?.addEventListener('click', () => { void connect(true); });
    dialog.querySelector('[data-sync-now]')?.addEventListener('click', () => { void bridge.resume(); });
    dialog.querySelector('[data-sync-off]')?.addEventListener('click', async () => {
      await bridge.disconnect();
      dialog.close();
      say('已解除本机连接，学习记录仍保存在当前浏览器。');
    });
  }

  async function openOriginal() {
    if (!current) return;
    const paper = current.paper;
    const physical = paper.sections.length ? pageNow()[0] : 1;
    const popup = window.open('', '_blank');
    if (popup) {
      popup.opener = null;
      popup.document.title = '正在读取原卷';
      popup.document.body.textContent = '正在读取原卷…';
    }
    try {
      const source = await bridge.original(paper.id, paper.format);
      const url = URL.createObjectURL(source);
      if (popup && !popup.closed) popup.location.replace(url + (paper.format === 'pdf' ? `#page=${physical}` : ''));
      else {
        const link = document.createElement('a');
        link.href = url;
        link.download = `CET6-${paper.id}.${paper.format}`;
        document.body.append(link);
        link.click();
        link.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 300000);
    } catch (error) {
      popup?.close();
      say(error.message);
    }
  }

  const limitString = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : '';
  const number = (value, limit) => Number.isFinite(value) && value >= 0 ? Math.min(value, limit) : 0;
  const timestamp = value => number(value, 8.64e15);

  function cleanCard(item) {
    const {word} = item;
    return {word, definition: limitString(item.definition, 1500), phonetic: limitString(item.phonetic, 120),
      context: limitString(item.context, 500), surface: limitString(item.surface, 80), paper: validPaperId.test(item.paper) ? item.paper : '',
      section: Math.floor(number(item.section, 200)), index: Math.floor(number(item.index, 200)),
      paragraph: typeof item.paragraph === 'number' ? Math.floor(number(item.paragraph, 10000)) : null,
      offset: typeof item.offset === 'number' ? Math.floor(number(item.offset, 10000)) : null,
      created: timestamp(item.created), updated: timestamp(item.updated), due: timestamp(item.due),
      interval: number(item.interval, 365), streak: number(item.streak, 10000), times: number(item.times, 10000), lapses: number(item.lapses, 10000)};
  }

  function cleanCloud(input) {
    if (!input || input.version !== 1 || !input.records || typeof input.records !== 'object' || Array.isArray(input.records)) throw new Error('格式无效');
    const records = Object.fromEntries(Object.entries(input.records).filter(([word, item]) =>
      validWord.test(word) && item?.word === word).map(([word, item]) => [word,
      item.deleted === true ? {word, deleted: true, updated: timestamp(item.updated)} : cleanCard(item)]));
    if (Object.keys(records).length !== Object.keys(input.records).length) throw new Error('生词记录格式无效');
    const places = Object.fromEntries(Object.entries(input.places || {}).filter(([id, place]) => validPaperId.test(id) &&
      Number.isInteger(place?.section) && place.section >= 0 && Number.isInteger(place.index) && place.index >= 0 &&
      (!byId.has(id) || byId.get(id).sections[place.section]?.pages[place.index])).map(([id, place]) => [id,
      {section: place.section, index: place.index, updated: timestamp(place.updated)}]));
    const recent = input.recent && validPaperId.test(input.recent.id) ? {id: input.recent.id, updated: timestamp(input.recent.updated)} : null;
    return {version: 1, records, places, recent};
  }

  function backupCloud(input) {
    const records = Object.fromEntries(Object.values(input.cards || {}).filter(item => typeof item?.word === 'string' && validWord.test(item.word)).map(item => [item.word, item]));
    for (const [word, updated] of Object.entries(input.removed || {})) {
      if (!own(records, word) || updated > records[word].updated) Object.defineProperty(records, word, {value: {word, updated, deleted: true}, enumerable: true});
    }
    return cleanCloud({version: 1, records, places: input.places, recent: input.recent ? {id: input.recent, updated: input.recentUpdated} : null});
  }

  function cloudSnapshot() { return backupCloud(data); }

  function applyCloud(model, repaint = true) {
    const records = Object.values(model.records);
    data.cards = Object.fromEntries(records.filter(item => !item.deleted).map(item => [item.word, item]));
    data.removed = Object.fromEntries(records.filter(item => item.deleted).map(item => [item.word, item.updated]));
    data.places = model.places;
    data.recent = model.recent?.id || '';
    data.recentUpdated = model.recent?.updated || 0;
    persist(false);
    if (!repaint) return;
    if (flash?.words.length) {
      const original = flash.words[0];
      flash.words = flash.words.filter(word => findCard(word));
      if (flash.words[0] !== original) { flash.hint = false; flash.revealed = false; render(); }
      else refreshCounts();
    } else if (route === 'paper') {
      refreshCounts();
      if (!document.activeElement?.closest('#lookup-form')) paintGlossary();
      for (const token of shell.querySelectorAll('.word')) token.classList.toggle('is-saved', Boolean(findCard(lookup(token.textContent).word) || findCard(corrections.get(`${token.dataset.paragraph}/${token.dataset.offset}`)?.word)));
    } else if (route === 'bank' && document.activeElement?.id === 'bank-search') {
      shell.querySelector('#bank-results').innerHTML = bankRows();
      shell.querySelector('.viewhead p').textContent = `共 ${cards().length} 个词，点开查看释义和真题出处。`;
      refreshCounts();
    } else render();
  }

  function importCards(input) {
    if (!input || input.version !== 1 || !input.cards || typeof input.cards !== 'object' || Array.isArray(input.cards)) throw new Error('格式无效');
    const imported = backupCloud(input);
    applyCloud(PickerSync.merge(cloudSnapshot(), imported), false);
    if (Number.isInteger(input.scale) && input.scale >= 16 && input.scale <= 29) data.scale = input.scale;
    persist();
    flash = null;
    render();
    say(`已合并备份中的 ${Object.values(imported.records).filter(item => !item.deleted).length} 个词`);
  }

  function turnPage(action, value) {
    if (action === 'page') current.index += value;
    else if (action === 'jump') current.index = value;
    else { current.section = value; current.index = 0; }
    activeWord = null;
    focusToken = null;
    remember();
    render();
    const focus = action === 'page' ? '.article' : action === 'jump' ? '#jump-page' : '.section-tabs [aria-pressed="true"]';
    shell.querySelector(focus)?.focus({preventScroll: true});
    window.scrollTo(0, 0);
  }

  shell.addEventListener('click', event => {
    const word = event.target.closest('.word');
    if (word) return openWord(word);
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const {action, index, delta, id} = button.dataset;
    if (action === 'catalog') {
      event.preventDefault();
      const catalog = shell.querySelector('#paper-catalog');
      catalog.scrollIntoView({block: 'start'});
      catalog.focus({preventScroll: true});
    }
    if (action === 'more') {
      const old = visibleLimit;
      visibleLimit += 12;
      shell.querySelector('#paper-tiles').innerHTML = paperTiles();
      shell.querySelectorAll('.paper-tile')[old]?.focus();
    }
    if (action === 'page' || action === 'section') turnPage(action, Number(delta ?? index));
    if (action === 'font') {
      data.scale = Math.max(16, Math.min(29, data.scale + Number(delta)));
      shell.querySelector('.article').style.fontSize = `${data.scale}px`;
      persist(false);
    }
    if (action === 'closeWord') closeWord();
    if (action === 'speak') speak(activeWord?.word || flash?.words[0]);
    if (action === 'saveWord' && activeWord) {
      if (activeWord.definition) addWord(activeWord, activeWord.definition);
      else detail(activeWord, false, true);
    }
    if (action === 'backup') backup();
    if (action === 'cloud') cloudDialog();
    if (action === 'original') void openOriginal();
    if (action === 'filterBank') {
      bankFilter = id;
      shell.querySelectorAll('.chip').forEach(chip => chip.setAttribute('aria-pressed', String(chip.dataset.id === id)));
      shell.querySelector('#bank-results').innerHTML = bankRows();
    }
    if (['source', 'cardDetail', 'edit'].includes(action)) {
      const card = findCard(button.closest('.bank-row').dataset.word);
      if (action === 'source') goToSource(card);
      else detail(card, action === 'edit');
    }
    if (['start', 'reveal', 'hint', 'rate'].includes(action)) reviewUpdate(action, id);
  });

  shell.addEventListener('submit', event => {
    if (event.target.id !== 'lookup-form') return;
    event.preventDefault();
    const submitted = new FormData(event.target);
    const value = submitted.get('word').trim();
    if (!validWord.test(normalize(value))) return say('请输入英文单词或短语。');
    const entry = lookup(value);
    const keep = activeWord?.context && (entry.word === activeWord.word || submitted.has('correction'));
    if (!keep) focusToken?.classList.remove('is-active');
    activeWord = keep ? {...activeWord, ...entry} : {...entry, surface: value, context: '', paper: ''};
    paintGlossary();
    shell.querySelector('#lookup-form input')?.focus();
  });

  shell.addEventListener('change', event => {
    if (event.target.id === 'jump-page') return turnPage('jump', Number(event.target.value));
    if (event.target.id === 'year-filter') selectedYear = event.target.value;
    else if (event.target.id === 'month-filter') selectedMonth = event.target.value;
    else return;
    visibleLimit = 9;
    shell.querySelector('#paper-tiles').innerHTML = paperTiles();
  });

  shell.addEventListener('input', event => {
    if (event.target.id !== 'bank-search') return;
    bankSearch = event.target.value;
    shell.querySelector('#bank-results').innerHTML = bankRows();
  });

  restore.addEventListener('change', async () => {
    const file = restore.files[0];
    restore.value = '';
    if (!file) return;
    try { importCards(JSON.parse(await file.text())); }
    catch { say('读取失败，请选择六级拾词导出的 JSON 备份。'); }
  });

  document.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]')) return;
    if (event.key === 'Escape' && activeWord) closeWord();
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(event.target.tagName)) return;
    if (route === 'paper' && ['ArrowRight', 'ArrowLeft'].includes(event.key) && event.target.closest('.article')) {
      const tokens = [...shell.querySelectorAll('.word')];
      const position = tokens.indexOf(event.target);
      const next = position < 0 ? (event.key === 'ArrowRight' ? 0 : tokens.length - 1) : position + (event.key === 'ArrowRight' ? 1 : -1);
      if (tokens[next]) { event.preventDefault(); tokens[next].focus(); }
    }
    if (route !== 'review' || !flash?.words.length || event.repeat) return;
    if (event.code === 'Space' && !flash.revealed && !event.target.closest('a, button, input')) {
      event.preventDefault();
      reviewUpdate('reveal');
    }
    if (flash.revealed && /^[123]$/.test(event.key)) {
      event.preventDefault();
      reviewUpdate('rate', ['again', 'hard', 'known'][Number(event.key) - 1]);
    }
  });

  window.addEventListener('hashchange', navigate);
  navigate();
  void bridge.resume();
})();
