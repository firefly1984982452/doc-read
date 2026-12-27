(() => {
  const article = document.querySelector('main > article');
  if (article.parentElement.classList.contains('summary-only')) return;
  const progress = document.getElementById('reading-progress');
  // 导图编号与讲述顺序不一定相同，沿正文的实际顺序查找。
  const headings = [...article.querySelectorAll('.map-title[id]')];
  const menus = [...document.querySelectorAll('main nav')].map(nav => ({
    nav,
    title: nav.querySelector('b'),
    links: new Map([...nav.querySelectorAll('a[href^="#"]')].map(a => [a.hash.slice(1), a]))
  }));
  let current = null;
  let jump = location.hash.slice(1);
  let frame = 0;
  let menuMoved = false;

  function readingSection(height, atEnd) {
    // 点击目录或直接打开章节链接时，尊重确切目标（包括同一行的并列标题）。
    if (jump) {
      const target = document.getElementById(jump);
      if (target?.matches('.map-title')) {
        const top = target.getBoundingClientRect().top;
        const offset = parseFloat(getComputedStyle(target).scrollMarginTop);
        if (Math.abs(top - offset) <= 1 || (atEnd && top >= offset - 1 && top < height)) {
          return target;
        }
      }
      jump = '';
    }
    if (atEnd) return headings[headings.length - 1];
    // 标题到达视口上半部就切换，不必等到这一节滑出屏幕。
    const line = height * 0.46;
    let low = 0, high = headings.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (headings[middle].getBoundingClientRect().top <= line) low = middle + 1;
      else high = middle;
    }
    return headings[low - 1];
  }

  function follow(section, reposition) {
    if (section === current && !reposition && !menuMoved) return;
    menuMoved = false;
    for (const {nav, title, links} of menus) {
      const link = links.get(section?.id);
      if (section !== current) {
        links.get(current?.id)?.removeAttribute('aria-current');
        link?.setAttribute('aria-current', 'location');
      }
      if (!nav.clientHeight) continue;
      if (!link) {
        nav.scrollTop = 0;
        continue;
      }
      // 只移动目录内部，避开吸顶的“快速定位”，不牵动正文和导图。
      const menu = nav.getBoundingClientRect();
      const top = menu.top + (title?.offsetHeight || 0);
      const item = link.getBoundingClientRect();
      const padding = (menu.bottom - top) * 0.16;
      if (item.top < top + padding || item.bottom > menu.bottom - padding) {
        nav.scrollTop += (item.top + item.bottom - top - menu.bottom) / 2;
      }
    }
    current = section;
  }

  function update(reposition = false) {
    const rect = article.getBoundingClientRect();
    const height = document.documentElement.clientHeight;
    const range = rect.height - height;
    const ratio = range > 0 ? Math.min(1, Math.max(0, -rect.top / range)) : Number(rect.bottom <= height);
    const section = readingSection(height, rect.bottom <= height + 1);
    follow(section, reposition);
    progress.hidden = rect.top >= height || !rect.height;
    progress.style.setProperty('--ratio', ratio);
    const percent = String(Math.round(ratio * 100));
    if (progress.getAttribute('aria-valuenow') !== percent) progress.setAttribute('aria-valuenow', percent);
  }

  function schedule() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  }

  function onJump() {
    jump = location.hash.slice(1);
    schedule();
  }
  window.addEventListener('scroll', schedule, {passive: true});
  window.addEventListener('hashchange', onJump);
  window.addEventListener('pageshow', onJump);
  window.addEventListener('resize', () => update(true));
  for (const {nav} of menus) {
    // 读者可单独翻看目录，等正文再次滚动时再跟随。
    nav.addEventListener('scroll', () => { menuMoved = true; }, {passive: true});
    nav.closest('details')?.addEventListener('toggle', () => update(true));
    nav.addEventListener('click', event => {
      const a = event.target.closest('a');
      if (a && a.hash === location.hash) onJump();
    });
  }
  new ResizeObserver(() => update(true)).observe(document.querySelector('main'));
  document.fonts.ready.then(() => update(true));
  update(true);
})();

(() => {
  'use strict';
  const panel = document.querySelector('main > .audio-panel');
  if (!panel) return;
  const get = cls => panel.querySelector(cls);
  const audio = get('audio'), toggle = get('.toggle'), seek = get('.seek');
  const mute = get('.mute'), volume = get('.volume'), speed = get('.speed');
  const status = get('.sync-status'), locate = get('.locate');
  const paras = [...document.querySelectorAll('main > article [data-voice]')];
  const url = panel.dataset.sync;
  const buttons = [];
  const ready = () => Number.isFinite(audio.duration) && audio.duration > 0;
  let times = [], matched = new Set(), skipped = new Set(), done = false;
  let current = -1, waiting = -1, follow = true, hasPosition = false, dragging = false;
  let poll = 0, sequence = 0, received = 0, pending = null, fallback = 0, progress = 0;
  let disposed = false;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  function time(sec) {
    if (!Number.isFinite(sec)) return '--:--:--';
    const n = Math.max(0, Math.floor(sec));
    return [Math.floor(n/3600), Math.floor(n/60)%60, n%60].map(v => String(v).padStart(2,'0')).join(':');
  }
  function label(button, text) {
    button.title = text;
    button.setAttribute('aria-label', text);
  }
  function toggleUI() {
    const playing = !audio.paused && !audio.ended;
    toggle.classList.toggle('playing', playing);
    label(toggle, playing ? '暂停' : '播放');
  }
  function volumeUI() {
    const quiet = audio.muted || !audio.volume;
    mute.classList.toggle('muted', quiet);
    volume.value = audio.muted ? 0 : audio.volume;
    label(mute, quiet ? '取消静音' : '静音');
  }
  function showTime(sec) {
    if (!dragging) seek.value = sec;
    get('.elapsed').textContent = time(sec);
    seek.style.setProperty('--played', (ready() ? 100*sec/audio.duration : 0) + '%');
    seek.setAttribute('aria-valuetext', time(sec) + ' / ' + time(audio.duration));
  }
  function metadata() {
    for (const el of [seek, get('.back'), get('.forward')]) el.disabled = !ready();
    if (!ready()) return;
    seek.max = audio.duration;
    get('.duration').textContent = time(audio.duration);
    showTime(audio.currentTime);
    if (pending !== null) { const sec = pending; pending = null; jump(sec, true); }
  }
  function cancelWait() {
    clearTimeout(fallback);
    if (waiting < 0) return;
    paras[waiting].classList.remove('voice-wait');
    waiting = -1;
    syncLabel();
  }
  function markerAt(t) {
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (times[mid] <= t + .035) lo = mid + 1;
      else hi = mid;
    }
    while (lo && skipped.has(lo-1)) --lo;
    return lo-1;
  }
  function syncLabel() {
    if (!url) return;
    const info = waiting >= 0 ? '正在定位段首' : !follow ? '已暂停跟随' :
      !done ? ('对齐中 ' + Math.floor(progress) + '%') : current < 0 ? '原文同步' :
        (matched.has(current) ? '第 ' + (current+1) + ' 段' : '近似定位');
    if (status.textContent !== info) status.textContent = info;
    status.title = done ? '按本机语音和原稿匹配的段落位置' : '正在本机分析声音。尚未匹配的段落按邻近时间估算。';
  }
  function highlight(sec, force=false) {
    if (!paras.length || !times.length || !hasPosition) return;
    const i = markerAt(sec), changed = current !== i;
    if (changed) {
      paras[current]?.classList.remove('speaking');
      buttons[current]?.removeAttribute('aria-current');
      current = i;
      paras[i]?.classList.add('speaking');
      buttons[i]?.setAttribute('aria-current','true');
      syncLabel();
    }
    if (i < 0) {
      if (force) window.scrollTo({top:0,behavior:'instant'});
      return;
    }
    if (!follow || (!force && !changed)) return;
    const rect = paras[i].getBoundingClientRect();
    const head = matchMedia('(max-width:920px)').matches ? panel.offsetHeight + 14 : 49;
    if (force || rect.top < head || rect.bottom > innerHeight - 34) {
      const space = Math.max(0, innerHeight - head);
      const y = head + Math.max(0,Math.min(space*.29,(space-rect.height)/2));
      window.scrollBy({top:rect.top-y,behavior:force||reduce.matches?'instant':'smooth'});
    }
  }
  async function play() {
    try {
      hasPosition = true;
      await audio.play();
    } catch (err) {
      if (err.name !== 'AbortError') {
        get('.audio-error').hidden = false;
        get('.audio-error').textContent = '请再次点播放按钮。';
      }
    }
  }
  function jump(sec, start=false) {
    cancelWait();
    if (!ready()) {
      pending = sec;
      if (audio.networkState === 0) audio.load();
      return;
    }
    const t = Math.min(audio.duration,Math.max(0,sec));
    hasPosition = follow = true;
    audio.currentTime = t;
    showTime(t);
    highlight(t,true);
    syncLabel();
    if (!done && (!start || !audio.paused)) requestTiming('at=' + t.toFixed(1));
    if (start) play();
  }
  function paragraph(i) {
    cancelWait();
    if (times.length && (done || matched.has(i))) {
      jump(times[i],true);
      return;
    }
    // 初次听新书时，优先识别所点段落附近的声音，避免直接从猜测的位置播放。
    audio.pause();
    waiting = i;
    paras[i].classList.add('voice-wait');
    syncLabel();
    requestTiming('p=' + i);
    fallback = setTimeout(() => {
      if (waiting !== i) return;
      if (times.length) { jump(times[i],true); status.textContent = '近似定位'; }
      else { cancelWait(); status.textContent = '请稍后重试'; }
    },15000);
  }
  function useTiming(data) {
    if (data.error) throw Error('cannot align');
    if (data.times?.length === paras.length) {
      times = data.times;
      matched = new Set(data.matched);
      skipped = new Set(data.skipped || []);
      progress = data.progress;
      done = data.done;
      buttons.forEach((btn,i) => {
        btn.hidden = skipped.has(i);
        const mark = matched.has(i) ? '' : '约 ';
        btn.dataset.hint = '从这里开始播放  ' + mark + time(times[i]);
        btn.setAttribute('aria-label', '第' + (i+1) + '段，' + btn.dataset.hint);
      });
      if (waiting >= 0 && (matched.has(waiting) || skipped.has(waiting) || done)) {
        const i = waiting;
        cancelWait();
        if (!skipped.has(i)) jump(times[i],true);
      } else if (waiting < 0 && !dragging) highlight(audio.currentTime);
    }
    syncLabel();
  }
  async function requestTiming(focus='') {
    if (!url || done || disposed || (document.hidden && audio.paused && waiting === -1 && !focus)) return;
    clearTimeout(poll);
    const id = ++sequence;
    try {
      const res = await fetch(url + (focus ? '?' + focus : ''), {
        method:'POST', headers:{'X-Local-Reader':'1'}, cache:'no-store', signal:AbortSignal.timeout(7000)
      });
      if (!res.ok) throw Error('timing unavailable');
      const data = await res.json();
      if (disposed || id < received) return;
      received = id;
      useTiming(data);
    } catch {
      if (id === sequence) status.textContent = '同步暂不可用';
    } finally {
      if (!done && !disposed && id === sequence) {
        poll = setTimeout(() => requestTiming(), waiting>=0 || !times.length ? 650 : audio.paused ? 4200 : 1600);
      }
    }
  }

  get('.sync-row').hidden = !url || !paras.length;
  // 防止一行中的滑动触发正文浏览模式，或使 seek 失去拖动状态。
  seek.style.touchAction = 'none';
  const outside = paras.map(p => parseFloat(getComputedStyle(p).textIndent) < 24);
  paras.forEach((p,i) => {
    const b = document.createElement('button');
    b.className = 'voice-start';
    b.type = 'button';
    b.dataset.hint = '从这里开始播放';
    b.setAttribute('aria-label', '第' + (i+1) + '段，从这里开始播放');
    b.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 1Q2 0 3 .5L11 5.4Q12 6 11 6.6L3 11.5Q2 12 2 11Z"/></svg>';
    b.addEventListener('click', () => paragraph(i));
    if (outside[i]) p.classList.add('voice-outside');
    p.prepend(b);
    buttons.push(b);
  });
  toggle.onclick = () => {
    cancelWait();
    if (audio.paused) { follow = true; syncLabel(); play(); }
    else audio.pause();
  };
  get('.back').onclick = () => jump(audio.currentTime-15);
  get('.forward').onclick = () => jump(audio.currentTime+15);
  mute.onclick = () => {
    if (audio.volume === 0) { audio.volume = .6; audio.muted = false; }
    else audio.muted = !audio.muted;
  };
  volume.oninput = () => { audio.volume = Number(volume.value); audio.muted = audio.volume === 0; };
  speed.onchange = () => { audio.playbackRate = Number(speed.value); };
  locate.onclick = () => {
    hasPosition = follow = true;
    highlight(audio.currentTime,true);
    syncLabel();
    if (!done) requestTiming('at=' + audio.currentTime);
  };
  seek.onpointerdown = () => { dragging = true; cancelWait(); };
  seek.oninput = () => {
    const t = Number(seek.value);
    hasPosition = follow = true;
    showTime(t);
    highlight(t,true);
    if (!dragging) jump(t);
  };
  function commitSeek() {
    if (!dragging) return;
    dragging = false;
    jump(Number(seek.value));
  }
  seek.onchange = commitSeek;
  seek.onpointercancel = commitSeek;
  window.addEventListener('pointerup',commitSeek);
  audio.addEventListener('timeupdate', () => {
    if (!dragging) { showTime(audio.currentTime); highlight(audio.currentTime); }
  });
  audio.addEventListener('seeking', () => {
    if (dragging) return;
    hasPosition = follow = true;
    showTime(audio.currentTime);
    highlight(audio.currentTime,true);
  });
  audio.addEventListener('play', () => {
    toggleUI(); hasPosition = true; get('.audio-error').hidden = true;
    highlight(audio.currentTime);
    if (!done) requestTiming('at=' + audio.currentTime);
  });
  audio.addEventListener('pause', toggleUI);
  audio.addEventListener('ended', toggleUI);
  audio.addEventListener('volumechange', volumeUI);
  audio.addEventListener('loadedmetadata', metadata);
  audio.addEventListener('durationchange', metadata);
  function failure() {
    get('.audio-controls').hidden = true;
    get('.audio-error').hidden = false;
    clearTimeout(poll);
  }
  audio.addEventListener('error',failure);
  function browse() {
    if (!hasPosition || !follow) return;
    follow = false;
    syncLabel();
  }
  for (const ev of ['wheel','touchmove']) window.addEventListener(ev,e=>{
    if (!e.target.closest('aside,nav')) browse();
  },{passive:true});
  document.querySelectorAll('main nav').forEach(nav => nav.addEventListener('click',browse));
  window.addEventListener('keydown',event=>{
    if (!event.target.closest('input,button,select') && ['PageDown','PageUp','Home','End','ArrowDown','ArrowUp'].includes(event.key)) browse();
  });
  window.addEventListener('pagehide',()=>{ disposed=true; clearTimeout(poll); cancelWait(); });
  window.addEventListener('pageshow',e=>{ if(e.persisted){ disposed=false; requestTiming(); } });
  document.addEventListener('visibilitychange',()=>{ if (!document.hidden) requestTiming(); });
  audio.controls = false;
  get('.audio-controls').hidden = false;
  metadata(); toggleUI(); volumeUI();
  if (audio.error) failure();
  else if (url) { syncLabel(); requestTiming(); }
})();
