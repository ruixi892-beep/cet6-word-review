(() => {
  'use strict';

  const repository = 'ruixi892-beep/cet6-word-review-progress';
  const apiRoot = `https://api.github.com/repos/${repository}`;
  const progressPath = '/contents/picker/progress-v1.json';
  const libraryPath = '/contents/picker/library-v1.json';
  const tokenKey = 'cet6-picker-github-v1';
  const legacyKey = 'cet6-sync-access-v1';
  const validToken = value => /^github_pat_[A-Za-z0-9_]{30,250}$/.test(value);
  const empty = () => ({version: 1, records: {}, places: {}, recent: null});
  const jsonAccept = 'application/vnd.github+json';
  const rawAccept = 'application/vnd.github.raw+json';
  const tokenLink = 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({
    name: 'CET6 personal study', target_name: 'ruixi892-beep', contents: 'write', expires_in: '365'
  });

  function stored(key) {
    try { return localStorage.getItem(key) || ''; }
    catch { return ''; }
  }

  function setStored(token) {
    try {
      if (token) localStorage.setItem(tokenKey, token);
      else localStorage.removeItem(tokenKey);
    } catch { /* Private browsing may block local storage. */ }
  }

  function orderProperties(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, orderProperties(value[key])]));
  }

  const keyFor = item => JSON.stringify(orderProperties(item));

  function newest(left, right) {
    if (!left || !right) return left || right;
    if (left.updated !== right.updated) return left.updated > right.updated ? left : right;
    return keyFor(left) >= keyFor(right) ? left : right;
  }

  function mergeEntries(left, right) {
    return Object.fromEntries([...new Set([...Object.keys(left), ...Object.keys(right)])].sort().map(key => [
      key, newest(Object.hasOwn(left, key) ? left[key] : null, Object.hasOwn(right, key) ? right[key] : null)
    ]));
  }

  function merge(left, right) {
    return {version: 1, records: mergeEntries(left.records, right.records), places: mergeEntries(left.places, right.places), recent: newest(left.recent, right.recent)};
  }

  function encode(value) {
    const bytes = new TextEncoder().encode(JSON.stringify(value) + '\n');
    let binary = '';
    for (let start = 0; start < bytes.length; start += 8192) binary += String.fromCharCode(...bytes.subarray(start, start + 8192));
    return btoa(binary);
  }

  function decode(value) {
    const bytes = Uint8Array.from(atob(value.replace(/\s+/g, '')), char => char.charCodeAt(0));
    return JSON.parse(new TextDecoder().decode(bytes));
  }

  class RequestError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  }

  async function request(token, path, accept = jsonAccept, body) {
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 45000);
    try {
      const headers = {Authorization: `Bearer ${token}`, Accept: accept};
      if (body) headers['Content-Type'] = 'application/json';
      const response = await fetch(apiRoot + path, {
        method: body ? 'PUT' : 'GET', headers, body: body && JSON.stringify(body), signal: abort.signal,
        redirect: 'error', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer'
      });
      if (response.ok) {
        if (!body && /\/original\//.test(path)) return await response.arrayBuffer();
        return await response.json();
      }
      if (response.status === 429 || response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0') {
        throw new RequestError(429, 'GitHub 暂时限制了请求，稍后会重试。');
      }
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        throw new RequestError(response.status, '请检查授权码及私有仓库的 Contents 读写权限。');
      }
      if (body && response.status === 409) throw new RequestError(409, '两台设备同时更新。');
      if (body && response.status === 422) {
        const problem = await response.json();
        if (/sha|conflict|already exists/i.test(problem.message || '')) throw new RequestError(409, '两台设备同时更新。');
      }
      throw new RequestError(response.status, 'GitHub 暂时无法完成请求。');
    } catch (error) {
      if (error instanceof RequestError) throw error;
      throw new RequestError(0, '暂时连不上 GitHub，请检查网络后重试。');
    } finally {
      clearTimeout(timeout);
    }
  }

  async function checkPrivate(token) {
    const repo = await request(token, '');
    if (repo.private !== true || repo.full_name?.toLowerCase() !== repository) {
      throw new RequestError(403, '资料仓库需要保持私有。');
    }
  }

  const paperIdPattern = /^20\d{2}-(?:0[1-9]|1[0-2])-(?:[123]|combined)$/;
  const sectionLabels = new Set(['试卷正文', '写作', '听力', '阅读', '翻译', '参考答案']);

  function validateLibrary(document) {
    const items = document?.papers;
    if (document?.version !== 1 || !Array.isArray(items) || !items.length || items.length > 200 ||
        new Set(items.map(paper => paper?.id)).size !== items.length || items.some(paper =>
          !paperIdPattern.test(paper?.id) || paper.session !== paper.id.slice(0, 7) ||
          !/^(第[123]套|三套合卷)$/.test(paper.edition) || !['pdf', 'jpg'].includes(paper.format) || !Number.isInteger(paper.pages) ||
          !Array.isArray(paper.sections) || !paper.sections.length || paper.sections.some(section =>
            !sectionLabels.has(section?.title) || !Array.isArray(section.pages) || !section.pages.length ||
            section.pages.some(page => !Array.isArray(page) || !Number.isInteger(page[0]) || !Array.isArray(page[1]) ||
              page[1].some(text => typeof text !== 'string'))))) {
      throw new RequestError(422, '真题资料暂时无法读取。');
    }
    return items;
  }

  async function useCache(operation, value) {
    if (!('indexedDB' in window)) return null;
    try {
      const db = await new Promise((resolve, reject) => {
        const open = indexedDB.open('cet6-picker-papers', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('library');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      });
      try {
        return await new Promise((resolve, reject) => {
          const tx = db.transaction('library', operation === 'get' ? 'readonly' : 'readwrite');
          const box = tx.objectStore('library');
          const cacheId = `${repository}${libraryPath}`;
          const cmd = operation === 'get' ? box.get(cacheId) : operation === 'put' ? box.put(value, cacheId) : box.delete(cacheId);
          tx.oncomplete = () => resolve(cmd.result);
          tx.onerror = tx.onabort = () => reject(tx.error);
        });
      } finally { db.close(); }
    } catch { return null; }
  }

  function create(hooks) {
    let token = stored(tokenKey);
    if (!validToken(token)) token = '';
    let generation = 0;
    let busy = false;
    let pending = false;
    let timer;
    let ready = false;
    let loading = false;
    let misses = 0;
    let state = {phase: token ? 'loading' : 'off', message: ''};

    function publish(phase, message = '') {
      state = {phase, message};
      hooks.onStatus();
    }

    async function library(code) {
      const file = await request(code, libraryPath, rawAccept);
      validateLibrary(file);
      return file;
    }

    function schedule(delay = 950) {
      if (!token) return;
      clearTimeout(timer);
      timer = setTimeout(() => { void sync(); }, delay);
    }

    async function load() {
      if (!token || ready || loading) return;
      const run = generation;
      const code = token;
      loading = true;
      try {
        const cached = await useCache('get');
        if (run !== generation) return;
        if (cached) {
          try {
            hooks.onPapers(validateLibrary(cached));
            ready = true;
          } catch { await useCache('delete'); }
        }
        if (!ready) {
          await checkPrivate(code);
          const file = await library(code);
          if (run !== generation) return;
          await useCache('put', file);
          if (run !== generation) return;
          hooks.onPapers(file.papers);
          ready = true;
        }
        if (run === generation) await sync();
      } catch (error) {
        if (run === generation) publish('error', error.message);
      } finally { loading = false; }
    }

    async function connect(code) {
      if (!validToken(code)) throw new RequestError(422, '请输入以 github_pat_ 开头的细粒度授权码。');
      const run = ++generation;
      publish('loading', '正在验证授权并读取真题…');
      try {
        await checkPrivate(code);
        const file = await library(code);
        if (run !== generation) return false;
        await useCache('put', file);
        if (run !== generation) return false;
        token = code;
        setStored(code);
        hooks.onPapers(file.papers);
        ready = true;
        publish('connected', '已连接私有真题库。');
        await sync();
        return true;
      } catch (error) {
        if (run === generation) publish('error', error.message);
        throw error;
      }
    }

    async function readProgress(code) {
      let file;
      try { file = await request(code, progressPath, 'application/vnd.github.object+json'); }
      catch (error) {
        if (error.status === 404) return {cloud: empty()};
        throw error;
      }
      try {
        const raw = file.encoding === 'base64' ? decode(file.content) : await request(code, progressPath, rawAccept);
        if (!/^[a-f0-9]{40}$/.test(file.sha) || raw.version !== 1) throw new Error();
        return {cloud: hooks.clean(raw), sha: file.sha};
      } catch { throw new RequestError(422, '云端进度文件无法读取。'); }
    }

    async function sync() {
      if (!token || !ready) return;
      if (busy) { pending = true; return; }
      const code = token;
      const run = generation;
      clearTimeout(timer);
      busy = true;
      publish('syncing', '正在同步学习进度…');
      try {
        await checkPrivate(code);
        for (let attempt = 0; attempt < 3; attempt++) {
          const {cloud, sha} = await readProgress(code);
          if (run !== generation) return;
          const local = hooks.snapshot();
          const merged = merge(local, cloud);
          if (keyFor(local) !== keyFor(merged)) hooks.apply(merged);
          if (keyFor(cloud) === keyFor(merged)) break;
          try {
            await request(code, progressPath, jsonAccept, {message: 'Sync CET-6 word pickup progress', ...(sha ? {sha} : {}), content: encode(merged)});
            break;
          } catch (error) {
            if (error.status !== 409 || attempt === 2) throw error;
          }
        }
        if (run === generation) {
          misses = 0;
          publish('connected', '学习进度已同步。');
        }
      } catch (error) {
        if (run === generation) {
          publish('error', error.message);
          if ([0, 409, 429].includes(error.status) || error.status >= 500) {
            misses += 1;
            schedule(Math.min(120000, 10000 * misses));
          }
        }
      } finally {
        busy = false;
        if (pending) {
          pending = false;
          if (token && ready) schedule();
        }
      }
    }

    async function disconnect() {
      generation += 1;
      token = '';
      ready = false;
      clearTimeout(timer);
      setStored('');
      await useCache('delete');
      hooks.onPapers([]);
      publish('off');
    }

    function legacy() {
      const previous = stored(legacyKey);
      return validToken(previous) ? previous : '';
    }

    function resume() { return ready ? sync() : load(); }
    window.addEventListener('online', resume);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void resume();
    });

    return {
      resume, connect, disconnect, schedule, reuse: () => connect(legacy()),
      hasLegacy: () => Boolean(legacy()), connected: () => Boolean(token), status: () => state,
      async original(id, format) {
        if (!token || !paperIdPattern.test(id) || !['pdf', 'jpg'].includes(format)) throw new RequestError(403, '请先连接私有真题库。');
        const binary = await request(token, `/contents/picker/original/${id}.${format}`, rawAccept);
        return new Blob([binary], {type: format === 'pdf' ? 'application/pdf' : 'image/jpeg'});
      }
    };
  }

  window.PickerSync = {create, merge, tokenLink, repository};
})();
