/**
 * 더치지직 (The Chzzk) 무백엔드 웹버전 & 안드로이드 APK 네이티브 브릿지 전용 폴리필
 * - GEMINI.md 격리 규칙: 이 파일 내 웹 전용 UI/동작은 오직 window.__IS_STATIC_WEB__ === true 일 때만 활성화되며
 *   PC 클라이언트(TheChzzk.exe) 실행 시에는 단 1픽셀도 영향을 주지 않습니다.
 */

(function() {
  const originalFetch = window.fetch.bind(window);
  const host = window.location.hostname;
  const isLocalHost = (host === '127.0.0.1' || host === 'localhost') && window.location.protocol !== 'file:';
  const hasAndroidBridge = Boolean(window.AndroidChzzk);

  // 정적 호스팅(GitHub Pages 등), file:, Android WebView, 또는 강제 플래그 시 정적 웹/앱 모드 활성화
  window.__IS_STATIC_WEB__ = Boolean(window.__FORCE_STATIC_WEB__ || hasAndroidBridge || !isLocalHost);

  // Android APK 및 터치 모바일 디바이스 클래스 부여 (PC 데스크톱 무영향)
  if (hasAndroidBridge) {
    document.documentElement.classList.add('is-android-apk', 'is-touch-mobile');
  } else if (
    window.matchMedia &&
    (window.matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 0 && window.innerWidth <= 1024))
  ) {
    document.documentElement.classList.add('is-touch-mobile');
  }

  // 기존 구형 서비스 워커 캐시가 구버전 JS를 서빙하지 않도록 정적 웹 호스팅에서 정리
  if (window.__IS_STATIC_WEB__ && !hasAndroidBridge && window.location.protocol.startsWith('http') && 'serviceWorker' in navigator) {
    navigator.serviceWorker.getRegistrations().then((regs) => {
      regs.forEach((r) => r.unregister());
    }).catch(() => {});
  }

  const LS_PREFIX = 'thechzzk_web_';
  function lsGet(k, def) {
    try {
      const v = localStorage.getItem(LS_PREFIX + k);
      return v ? JSON.parse(v) : def;
    } catch (e) { return def; }
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(LS_PREFIX + k, JSON.stringify(v));
    } catch (e) {}
  }

  // HTML 엔티티 디코딩 + 줄바꿈 보존 (댓글/설명 내 &apos;, &#39;, <br> 이상 출력 방지)
  function decodeHtmlEntities(str) {
    if (!str) return '';
    let s = String(str)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, '');
    s = s
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;|&#39;|&#x27;/gi, "'")
      .replace(/&nbsp;/gi, ' ')
      .replace(/&#(\d+);/g, (_, n) => {
        const code = parseInt(n, 10);
        return (code > 0 && code < 0x110000) ? String.fromCodePoint(code) : _;
      })
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
        const code = parseInt(hex, 16);
        return (code > 0 && code < 0x110000) ? String.fromCodePoint(code) : _;
      });
    return s;
  }

  // XSS 방어용 텍스트 정제 헬퍼 (외부 API 응답 내 악성 HTML/스크립트 차단)
  function sanitizeText(str) {
    if (!str) return '';
    return decodeHtmlEntities(str);
  }

  // 영문 상대 날짜('2 days ago' 등) 한국어 표기 변환
  function formatKoreanRelativeTime(raw) {
    if (!raw) return '';
    const s = sanitizeText(raw).trim();
    const m = s.match(/^(\d+)\s+(second|seconds|minute|minutes|hour|hours|day|days|week|weeks|month|months|year|years)\s+ago/i);
    if (!m) return s;
    const n = m[1];
    const unit = m[2].toLowerCase();
    if (unit.startsWith('second')) return `${n}초 전`;
    if (unit.startsWith('minute')) return `${n}분 전`;
    if (unit.startsWith('hour')) return `${n}시간 전`;
    if (unit.startsWith('day')) return `${n}일 전`;
    if (unit.startsWith('week')) return `${n}주 전`;
    if (unit.startsWith('month')) return `${n}개월 전`;
    if (unit.startsWith('year')) return `${n}년 전`;
    return s;
  }

  // 안전한 YouTube ID 정제
  function cleanYtId(id) {
    return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  // 구형 브라우저/iOS/Android WebView 호환 타임아웃 fetch 래퍼
  async function fetchWithTimeout(url, options = {}, timeoutMs = 8500) {
    if (typeof AbortController !== 'undefined') {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), timeoutMs);
      try {
        return await originalFetch(url, { ...options, signal: ctrl.signal });
      } finally {
        clearTimeout(timer);
      }
    }
    return originalFetch(url, options);
  }

  /**
   * Fetch Naver neonplayer vodplay JSON directly via CORS on web first (apis.naver.com
   * allows CORS reads and avoids third-party reader proxies corrupting JSON responses),
   * falling back to proxyFetchJson (and native AndroidHttp on APK).
   */
  async function fetchVodPlayJson(vodUrl) {
    if (!window.AndroidChzzk) {
      try {
        const res = await fetchWithTimeout(vodUrl, { method: 'GET', credentials: 'omit' }, 6500);
        if (res && res.ok) {
          const data = await res.json();
          if (data && typeof data === 'object') return data;
        }
      } catch (_) {}
    }
    return await proxyFetchJson(vodUrl);
  }

  // 먼저 성공하는 Promise 반환 (구형 브라우저 호환 Promise.any)
  function firstResolved(promises) {
    return new Promise((resolve, reject) => {
      let remaining = promises.length;
      if (remaining === 0) return reject(new Error('empty'));
      promises.forEach(p => {
        Promise.resolve(p).then(resolve, () => {
          remaining--;
          if (remaining === 0) reject(new Error('all failed'));
        });
      });
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const comma = res.indexOf(',');
        resolve(comma !== -1 ? res.slice(comma + 1) : res);
      };
      reader.onerror = () => reject(new Error('blob read failed'));
      reader.readAsDataURL(blob);
    });
  }

  // 캐시 및 상태 저장소 (인플라이트 중복 차단 + SWR + 라이브 상세/채팅 캐시)
  const initCachedLives = lsGet('cached_lives', { ts: 0, lives: [] });
  let cachedLivesList = Array.isArray(initCachedLives.lives) ? initCachedLives.lives : [];
  let cachedLivesTs = initCachedLives.ts || 0;
  let lastManualRefreshClickTs = 0;
  let bgLivesRefreshInFlight = false;
  const inflightProxyMap = {};
  const liveDetailCache = {};
  const chatAccessCache = {};
  const emojiPackCache = {};
  const channelChatIdMap = {};
  const commentTokenVideoMap = {};
  const ytOembedCache = {};
  const webRecorderJobs = {};
  const webCompletedRecordings = []; // 브라우저 녹화 또는 폴더에서 불러온 비디오
  const webCompletedClips = [];      // 웹 클립 다운로드 / 에디터 이동 클립
  const webLocalCaptures = [];       // 폴더에서 불러온 이미지 또는 캡처
  let selectedDirectoryHandle = null;

  const androidClipDownloads = {};
  window.__onAndroidClipDownload = function(reqId, jsonStr) {
    const entry = androidClipDownloads[reqId];
    if (!entry) return;
    delete androidClipDownloads[reqId];
    clearTimeout(entry.timer);
    try {
      entry.resolve(JSON.parse(jsonStr || '{}'));
    } catch (e) {
      entry.resolve({ success: false, error: '응답 파싱 오류' });
    }
  };

  function androidDownloadClipAsync(fileUrl, filename, timeoutMs = 25000) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.downloadClipNative !== 'function') {
      return Promise.resolve({ success: false, unsupported: true });
    }
    return new Promise((resolve) => {
      const reqId = 'clipdl_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const timer = setTimeout(() => {
        delete androidClipDownloads[reqId];
        resolve({ success: false, error: '다운로드 시간 초과' });
      }, timeoutMs);
      androidClipDownloads[reqId] = { resolve, timer };
      try {
        window.AndroidChzzk.downloadClipNative(reqId, fileUrl, filename);
      } catch (e) {
        clearTimeout(timer);
        delete androidClipDownloads[reqId];
        resolve({ success: false, error: e.message || '다운로드 호출 오류' });
      }
    });
  }

  function formatTrackQualityLabel(rep) {
    const w = Number(rep && rep.width) || 0;
    const h = Number(rep && rep.height) || 0;
    const p = (w > 0 && h > 0) ? Math.min(w, h) : Math.max(w, h);
    return p > 0 ? `${p}p` : '고화질';
  }

  async function proxyFetchJsonOrJsonp(targetUrl) {
    if (window.AndroidChzzk) {
      try {
        const raw = await androidFetchTextAsync(targetUrl, 8500);
        if (raw) {
          const s = raw.indexOf('{');
          const e = raw.lastIndexOf('}');
          if (s !== -1 && e > s) return JSON.parse(raw.slice(s, e + 1));
        }
      } catch (e) {}
    }
    const candidates = [
      `https://r.jina.ai/${targetUrl}`,
      `https://api.allorigins.win/raw?url=${encodeURIComponent(targetUrl)}`,
      `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`
    ];
    try {
      return await firstResolved(candidates.map(async (u, idx) => {
        const res = await fetchWithTimeout(u, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer' }, 5500);
        if (!res.ok) throw new Error('status ' + res.status);
        let txt = await res.text();
        if (idx === 0) {
          const mdMarker = txt.indexOf('Markdown Content:');
          if (mdMarker !== -1) txt = txt.slice(mdMarker + 'Markdown Content:'.length);
        }
        const s = txt.indexOf('{');
        const e = txt.lastIndexOf('}');
        if (s === -1 || e <= s) throw new Error('not json/jsonp');
        return JSON.parse(txt.slice(s, e + 1));
      }));
    } catch (e) {
      return null;
    }
  }

  document.addEventListener('click', (e) => {
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('#refreshLivesBtn')) {
      lastManualRefreshClickTs = Date.now();
    }
  }, true);

  function parseJinaJson(txt) {
    if (!txt) return null;
    let startIdx = -1;
    const mdMarker = txt.indexOf('Markdown Content:');
    if (mdMarker !== -1) {
      startIdx = txt.indexOf('{', mdMarker);
    }
    if (startIdx === -1) {
      const nlBrace = txt.indexOf('\n{');
      if (nlBrace !== -1) startIdx = nlBrace + 1;
    }
    if (startIdx === -1) {
      startIdx = txt.indexOf('{');
    }
    if (startIdx === -1) return null;
    const lastBrace = txt.lastIndexOf('}');
    const jsonSlice = (lastBrace > startIdx) ? txt.slice(startIdx, lastBrace + 1) : txt.slice(startIdx);
    const parsed = JSON.parse(jsonSlice);
    if (parsed && parsed.data && typeof parsed.data.content === 'string') {
      return JSON.parse(parsed.data.content);
    }
    return parsed;
  }

  // Android 네이티브 비동기 HTTP 브릿지 (JavaBridge 스레드 블로킹/ANR 원천 차단)
  const androidPendingFetches = {};
  let androidFetchSeq = 0;
  window.__onAndroidNativeFetch = function(reqId, bodyText) {
    const entry = androidPendingFetches[reqId];
    if (!entry) return;
    delete androidPendingFetches[reqId];
    clearTimeout(entry.timer);
    entry.resolve(bodyText || '');
  };

  function androidFetchTextAsync(targetUrl, timeoutMs = 8500) {
    if (!window.AndroidChzzk) return Promise.resolve('');
    if (typeof window.AndroidChzzk.nativeFetchAsync === 'function') {
      return new Promise((resolve) => {
        const reqId = 'andreq_' + (++androidFetchSeq) + '_' + Date.now();
        const timer = setTimeout(() => {
          delete androidPendingFetches[reqId];
          resolve('');
        }, timeoutMs);
        androidPendingFetches[reqId] = { resolve, timer };
        try {
          window.AndroidChzzk.nativeFetchAsync(reqId, targetUrl);
        } catch (e) {
          clearTimeout(timer);
          delete androidPendingFetches[reqId];
          resolve('');
        }
      });
    }
    if (typeof window.AndroidChzzk.nativeFetch === 'function') {
      try {
        return Promise.resolve(window.AndroidChzzk.nativeFetch(targetUrl) || '');
      } catch (e) {
        return Promise.resolve('');
      }
    }
    return Promise.resolve('');
  }

  // ================= CORS 프록시 & Android Native Fetch (고속 병렬 헤지 레이스) =================
  async function proxyFetchJson(targetUrl) {
    // 0순위: Android APK 비동기 네이티브 HTTP 인터셉터 (CORS 0%, 스레드 블로킹 0%)
    if (window.AndroidChzzk) {
      try {
        const raw = await androidFetchTextAsync(targetUrl, 8500);
        if (raw && raw.trim().startsWith('{')) {
          return JSON.parse(raw);
        }
      } catch (e) {}
    }

    // 동일 URL 중복 동시 요청 방지
    if (inflightProxyMap[targetUrl]) {
      return inflightProxyMap[targetUrl];
    }

    const reqPromise = (async () => {
      const tryJina = async () => {
        const res = await fetchWithTimeout(`https://r.jina.ai/${targetUrl}`, {
          method: 'GET',
          credentials: 'omit',
          referrerPolicy: 'no-referrer'
        }, 5500);
        if (!res.ok) throw new Error('jina status ' + res.status);
        const txt = await res.text();
        const parsed = parseJinaJson(txt);
        if (parsed && (parsed.code === 200 || parsed.content || parsed.period)) {
          return parsed;
        }
        throw new Error('jina invalid payload');
      };

      const enc = encodeURIComponent(targetUrl);
      const tryBackups = () => {
        const backupProxies = [
          { url: `https://api.allorigins.win/raw?url=${enc}`, isGetWrap: false },
          { url: `https://api.allorigins.win/get?url=${enc}`, isGetWrap: true },
          { url: `https://api.codetabs.com/v1/proxy?quest=${enc}`, isGetWrap: false },
          { url: `https://corsproxy.org/?url=${enc}`, isGetWrap: false }
        ];
        return firstResolved(backupProxies.map(async (bp) => {
          const res = await fetchWithTimeout(bp.url, { method: 'GET', credentials: 'omit' }, 6500);
          if (!res.ok) throw new Error('status ' + res.status);
          const txt = await res.text();
          let parsed = JSON.parse(txt);
          if (bp.isGetWrap && parsed && typeof parsed.contents === 'string') {
            parsed = JSON.parse(parsed.contents);
          }
          if (parsed && (parsed.code === 200 || parsed.content || parsed.period)) {
            return parsed;
          }
          throw new Error('invalid payload');
        }));
      };

      // Staggered Hedged Race: Jina 우선 시작, 2.4초 초과 또는 즉시 실패 시 백업 프록시 병렬 경합
      let hedgeTimer = null;
      let triggerBackupsNow = null;
      const delayedBackups = new Promise((resolve, reject) => {
        let settled = false;
        const trigger = () => {
          if (settled) return;
          settled = true;
          tryBackups().then(resolve, reject);
        };
        triggerBackupsNow = () => {
          if (hedgeTimer) { clearTimeout(hedgeTimer); hedgeTimer = null; }
          trigger();
        };
        hedgeTimer = setTimeout(trigger, 2400);
      });

      const fastJina = tryJina().catch((err) => {
        if (triggerBackupsNow) triggerBackupsNow();
        throw err;
      });

      try {
        return await firstResolved([fastJina, delayedBackups]);
      } catch (e) {
        throw new Error('프록시를 통한 데이터 수신 실패: ' + targetUrl);
      } finally {
        if (hedgeTimer) clearTimeout(hedgeTimer);
      }
    })();

    inflightProxyMap[targetUrl] = reqPromise;
    try {
      return await reqPromise;
    } finally {
      delete inflightProxyMap[targetUrl];
    }
  }

  async function fetchLiveDetailCached(channelId) {
    const cid = String(channelId || '').trim();
    if (!cid) return { success: false, isOnline: false, error: '채널 ID 없음' };
    const cached = liveDetailCache[cid];
    if (cached && (Date.now() - cached.ts) < 25000) {
      return cached.data;
    }
    try {
      const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v2/channels/${cid}/live-detail`);
      const content = data && data.content;
      if (!content || content.status !== 'OPEN') {
        return { success: false, isOnline: false, error: '현재 오프라인 상태입니다.' };
      }
      const pb = JSON.parse(content.livePlaybackJson || '{}');
      const mediaList = pb.media || [];
      const primary = mediaList.find(m => m.mediaId === 'LLHLS' || m.latency === 'lowLatency') || mediaList[0];
      if (!primary) return { success: false, isOnline: true, error: '스트림 경로 없음' };
      const hlsMedia = mediaList.find(m => m.mediaId === 'HLS');
      let thumb = content.liveImageUrl || '';
      if (thumb.includes('{type}')) thumb = thumb.replace('{type}', '720');
      const ch = content.channel || {};
      if (content.chatChannelId) channelChatIdMap[cid] = content.chatChannelId;

      const resObj = {
        success: true,
        isOnline: true,
        channelId: cid,
        channelName: sanitizeText(ch.channelName || cid),
        channelImageUrl: ch.channelImageUrl || './static/img/favicon.png',
        title: sanitizeText(content.liveTitle || ''),
        categoryValue: sanitizeText(content.liveCategoryValue || '기타'),
        userCount: content.concurrentUserCount || 0,
        thumbUrl: thumb,
        masterUrl: primary.path,
        streamUrl: primary.path,
        hlsUrl: hlsMedia ? hlsMedia.path : primary.path,
        encodingTracks: primary.encodingTrack || [],
        chatChannelId: content.chatChannelId || ''
      };
      liveDetailCache[cid] = { ts: Date.now(), data: resObj };
      return resObj;
    } catch (e) {
      return { success: false, isOnline: false, error: '방송 정보를 불러오지 못했습니다.' };
    }
  }

  // 홈/즐겨찾기 카드 터치·클릭 시작 시 백그라운드 선로딩(Pre-warm)으로 멀티뷰 등록 체감 대기시간 단축
  let hoverPrefetchTimer = null;
  document.addEventListener('pointerdown', (e) => {
    if (!window.__IS_STATIC_WEB__) return;
    const card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.live-card[data-channel-id]') : null;
    if (card && card.dataset.channelId) {
      fetchLiveDetailCached(card.dataset.channelId).catch(() => {});
    }
  }, { passive: true, capture: true });

  document.addEventListener('mouseover', (e) => {
    if (!window.__IS_STATIC_WEB__) return;
    const card = e.target && typeof e.target.closest === 'function' ? e.target.closest('.live-card[data-channel-id]') : null;
    if (!card || !card.dataset.channelId) return;
    const cid = card.dataset.channelId;
    if (hoverPrefetchTimer) clearTimeout(hoverPrefetchTimer);
    hoverPrefetchTimer = setTimeout(() => {
      fetchLiveDetailCached(cid).catch(() => {});
    }, 180);
  }, { passive: true });

  // Piped CORS API (한국어 지역/트렌딩 및 댓글 폴백)
  const PIPED_BASES = ['https://api.piped.private.coffee'];
  async function pipedFetchJson(ep) {
    for (const base of PIPED_BASES) {
      try {
        const res = await fetchWithTimeout(`${base}${ep}`, {
          credentials: 'omit',
          headers: { 'Accept-Language': 'ko-KR,ko;q=0.9' }
        }, 7000);
        if (res.ok) return await res.json();
      } catch (e) {}
      if (window.AndroidChzzk) {
        try {
          const raw = await androidFetchTextAsync(`${base}${ep}`, 7000);
          if (raw && (raw.trim().startsWith('{') || raw.trim().startsWith('['))) {
            return JSON.parse(raw);
          }
        } catch (e) {}
      }
    }
    return null;
  }

  // Invidious CORS-enabled API
  let invidiousBase = 'https://yt.chocolatemoo53.com';
  async function invidiousFetchJson(ep) {
    try {
      const res = await fetchWithTimeout(`${invidiousBase}${ep}`, { credentials: 'omit' }, 7000);
      if (res.ok) return await res.json();
    } catch (e) {}

    if (window.AndroidChzzk) {
      try {
        const raw = await androidFetchTextAsync(`${invidiousBase}${ep}`, 7000);
        if (raw && (raw.trim().startsWith('{') || raw.trim().startsWith('['))) {
          return JSON.parse(raw);
        }
      } catch (e) {}
    }

    // Live instance fallback
    try {
      const listRes = await fetchWithTimeout('https://api.invidious.io/instances.json?sort_by=health', { credentials: 'omit' }, 4500);
      if (listRes.ok) {
        const list = await listRes.json();
        for (const [, info] of list) {
          if (info && info.api && info.cors && info.uri && info.uri !== invidiousBase) {
            try {
              const r = await fetchWithTimeout(`${info.uri}${ep}`, { credentials: 'omit' }, 5000);
              if (r.ok) {
                invidiousBase = info.uri;
                return await r.json();
              }
            } catch (err) {}
          }
        }
      }
    } catch (e) {}
    return null;
  }

  function formatDuration(sec) {
    if (!sec || isNaN(sec) || sec < 0) return '';
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    return `${m}:${String(r).padStart(2, '0')}`;
  }

  const ytChannelMetaCache = {};

  function normalizeYtThumbUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    const u = rawUrl.trim();
    if (!u) return '';
    if (u.startsWith('./static/') || u.startsWith('./static/')) return u;
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('/ggpht/')) return 'https://yt3.ggpht.com' + u.slice(6);
    if (u.startsWith('/ytc/')) return 'https://yt3.ggpht.com' + u;
    if (u.startsWith('/vi/')) return 'https://i.ytimg.com' + u;
    if (u.startsWith('/')) return invidiousBase + u;
    if (u.startsWith('http://')) return 'https://' + u.slice(7);
    if (u.startsWith('https://')) return u;
    return '';
  }

  function resolveAvatarUrl(c, allowPlaceholder = true) {
    if (!c || typeof c !== 'object') return allowPlaceholder ? './static/img/favicon.png' : '';
    let rawUrl = '';
    if (Array.isArray(c.authorThumbnails) && c.authorThumbnails.length > 0) {
      const sorted = c.authorThumbnails.filter(t => t && t.url);
      const preferred = sorted.find(t => (t.width || 0) >= 88 && (t.width || 0) <= 240)
        || sorted[Math.min(2, sorted.length - 1)]
        || sorted[0];
      rawUrl = preferred ? (preferred.url || '') : '';
    } else if (c.avatarUrl) {
      rawUrl = c.avatarUrl;
    } else if (c.uploaderAvatar) {
      rawUrl = c.uploaderAvatar;
    } else if (c.channelAvatar) {
      rawUrl = c.channelAvatar;
    } else if (c.channelThumbnail) {
      rawUrl = c.channelThumbnail;
    } else if (c.channelImageUrl) {
      rawUrl = c.channelImageUrl;
    } else if (c.authorThumbnail) {
      rawUrl = c.authorThumbnail;
    } else if (c.thumbnail) {
      rawUrl = c.thumbnail;
    }
    const normalized = normalizeYtThumbUrl(rawUrl);
    if (normalized) return normalized;
    return allowPlaceholder ? './static/img/favicon.png' : '';
  }

  async function fetchYoutubeChannelMetaCached(cid, seedMeta = null) {
    const cleanId = cleanYtId(cid);
    if (!cleanId) return { channelId: '', channelName: '', avatar: '', subscriberCount: '' };
    const cached = ytChannelMetaCache[cleanId];
    if (cached && cached.avatar && (Date.now() - cached.ts) < 600000) {
      return cached;
    }
    let chName = (seedMeta && seedMeta.channelName) || '';
    let avatar = normalizeYtThumbUrl((seedMeta && seedMeta.avatar) || '');
    let subCount = (seedMeta && seedMeta.subscriberCount) || '';

    if (!avatar || !chName) {
      const chInfo = await invidiousFetchJson(`/api/v1/channels/${cleanId}?hl=ko`);
      if (chInfo && (chInfo.author || chInfo.authorThumbnails)) {
        chName = chName || sanitizeText(chInfo.author || '');
        avatar = avatar || resolveAvatarUrl(chInfo, false);
        if (!subCount && chInfo.subCount) subCount = `${Number(chInfo.subCount).toLocaleString()}명`;
      }
      if (!avatar) {
        const pCh = await pipedFetchJson(`/channel/${cleanId}`);
        if (pCh && (pCh.name || pCh.avatarUrl)) {
          chName = chName || sanitizeText(pCh.name || '');
          avatar = avatar || normalizeYtThumbUrl(pCh.avatarUrl || '');
          if (!subCount && pCh.subscriberCount >= 0) subCount = `${Number(pCh.subscriberCount).toLocaleString()}명`;
        }
      }
    }

    const meta = {
      ts: Date.now(),
      channelId: cleanId,
      channelName: chName,
      avatar: avatar || '',
      subscriberCount: subCount || ''
    };
    if (meta.avatar || meta.channelName) {
      ytChannelMetaCache[cleanId] = meta;
    }
    return meta;
  }

  function mapInvidiousVideo(item) {
    const vid = cleanYtId(item.videoId);
    const officialThumb = vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : './static/img/favicon.png';
    const cid = cleanYtId(item.authorId || '');
    const parsedAvatar = resolveAvatarUrl({ authorThumbnails: item.authorThumbnails }, false);
    const chAvatar = parsedAvatar || (cid && ytChannelMetaCache[cid] && ytChannelMetaCache[cid].avatar) || '';
    if (cid && parsedAvatar && !ytChannelMetaCache[cid]) {
      ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: sanitizeText(item.author || ''), avatar: parsedAvatar, subscriberCount: '' };
    }
    return {
      videoId: vid,
      id: vid,
      title: sanitizeText(item.title || ''),
      channelName: sanitizeText(item.author || 'YouTube'),
      channelTitle: sanitizeText(item.author || 'YouTube'),
      channelId: cid,
      channelUrl: item.authorUrl || '',
      channelThumbnail: chAvatar,
      channelImageUrl: chAvatar,
      thumbnail: officialThumb,
      thumbnails: [{ url: officialThumb }],
      duration: formatDuration(item.lengthSeconds),
      lengthSeconds: item.lengthSeconds || 0,
      viewCount: item.viewCount ? `${Number(item.viewCount).toLocaleString()}회` : sanitizeText(item.viewCountText || ''),
      publishedTime: formatKoreanRelativeTime(item.publishedText || ''),
      isLive: Boolean(item.liveNow)
    };
  }

  function mapPipedVideo(item) {
    let rawUrl = String(item.url || '');
    const m = rawUrl.match(/[?&]v=([\w-]{11})/);
    const vid = cleanYtId(m ? m[1] : rawUrl.split('/').pop());
    const officialThumb = vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : './static/img/favicon.png';
    const upUrl = String(item.uploaderUrl || '');
    const cid = cleanYtId(upUrl.startsWith('/channel/') ? upUrl.slice(9) : upUrl.split('/').pop());
    const parsedAvatar = resolveAvatarUrl({ uploaderAvatar: item.uploaderAvatar }, false);
    const chAvatar = parsedAvatar || (cid && ytChannelMetaCache[cid] && ytChannelMetaCache[cid].avatar) || '';
    if (cid && parsedAvatar) {
      ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: sanitizeText(item.uploaderName || ''), avatar: parsedAvatar, subscriberCount: '' };
    }
    return {
      videoId: vid,
      id: vid,
      title: sanitizeText(item.title || ''),
      channelName: sanitizeText(item.uploaderName || 'YouTube'),
      channelTitle: sanitizeText(item.uploaderName || 'YouTube'),
      channelId: cid,
      channelUrl: upUrl,
      channelThumbnail: chAvatar,
      channelImageUrl: chAvatar,
      thumbnail: officialThumb,
      thumbnails: [{ url: officialThumb }],
      duration: item.duration > 0 ? formatDuration(item.duration) : '',
      lengthSeconds: item.duration || 0,
      viewCount: (item.views != null && item.views >= 0) ? `${Number(item.views).toLocaleString()}회` : '',
      publishedTime: formatKoreanRelativeTime(item.uploadedDate || ''),
      isLive: Boolean(item.duration === -1 || item.isShort === false && item.uploadedDate == null && item.views >= 0 && !item.duration)
    };
  }

  // 사용자 브라우저의 한국어 환경(ko-KR)에서 공식 YouTube oEmbed로 영문 자동번역 제목을 한국어 원제목으로 복원 (순수 비동기 fetch로 JavaBridge 부하 0%)
  async function fetchYoutubeOembed(vid, timeoutMs = 2000) {
    if (!vid) return null;
    if (ytOembedCache[vid]) return ytOembedCache[vid];
    const target = `https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}&format=json`;
    try {
      const res = await fetchWithTimeout(target, { credentials: 'omit' }, timeoutMs);
      if (res.ok) {
        const d = await res.json();
        if (d && d.title) {
          ytOembedCache[vid] = d;
          return d;
        }
      }
    } catch (e) {}
    return null;
  }

  async function localizeVideosWithOEmbed(videos, maxCount = 24, timeoutMs = 1800) {
    if (!Array.isArray(videos) || videos.length === 0) return videos;
    const targets = videos
      .slice(0, maxCount)
      .filter(v => v && v.videoId && !/[\uac00-\ud7af]/.test(v.title || ''));
    if (targets.length === 0) return videos;
    await Promise.all(targets.map(async (v) => {
      const oem = await fetchYoutubeOembed(v.videoId, timeoutMs);
      if (oem) {
        if (oem.title) v.title = sanitizeText(oem.title);
        if (oem.author_name) {
          v.channelName = sanitizeText(oem.author_name);
          v.channelTitle = v.channelName;
        }
      }
    }));
    return videos;
  }

  function jsonResp(obj, status = 200) {
    return new Response(JSON.stringify(obj), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' }
    });
  }

  // YouTube IFrame Embed HTML 생성기 (iframe_api 로드 레이스 방지 + 다중 미러 스트림 폴백 + 한국어 기본화 + 쇼츠 프리로드 지원)
  function generateYoutubeEmbedHtml(videoId, slotIndex = 0, autoplay = true, startSeconds = 0, options = {}) {
    const cleanVid = cleanYtId(videoId);
    const safeSlot = parseInt(slotIndex, 10) || 0;
    const initialPreload = Boolean(options && options.preload);
    const isShortMode = Boolean(options && options.isShort);
    const autoplayVal = (autoplay || initialPreload) ? 1 : 0;
    const startSecVal = Math.max(0, parseInt(startSeconds, 10) || 0);
    const initialLoop = Boolean(options && options.loop);
    const safeOrigin = (window.location.origin && window.location.origin !== 'null' && !window.location.origin.startsWith('file:'))
      ? window.location.origin
      : 'https://www.youtube.com';
    const hlsJsUrl = (() => {
      try {
        const sc = Array.from(document.scripts || []).find(s => s.src && s.src.includes('hls.min.js'));
        if (sc && sc.src) return sc.src;
        return new URL('./static/js/hls.min.js', window.location.href).href;
      } catch (e) {
        return '';
      }
    })();

    return `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8">
  <meta name="referrer" content="strict-origin-when-cross-origin">
  <link rel="preconnect" href="https://www.youtube.com">
  <link rel="preconnect" href="https://i.ytimg.com">
  <link rel="preconnect" href="https://www.google.com">
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #000; overflow: hidden; display: flex; align-items: center; justify-content: center; user-select: none; position: relative; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    #player { width: 100% !important; height: 100% !important; border: none; ${isShortMode ? 'pointer-events: none;' : ''} }
    #tapToPlayOverlay {
      position: absolute; inset: 0; z-index: 20;
      display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
      background: rgba(0, 0, 0, 0.55); cursor: pointer;
    }
    .tap-play-btn {
      display: inline-flex; align-items: center; gap: 8px;
      padding: 10px 18px; border-radius: 999px; border: 1.5px solid #00ffa3;
      background: rgba(11, 14, 20, 0.92); color: #00ffa3; font-size: 13px; font-weight: 800;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.7);
    }
    #ytFallbackBox {
      position: absolute; inset: 0; z-index: 30;
      display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
      background: #0b0e14; color: #e2e8f0; text-align: center; padding: 16px;
    }
    .yt-fb-btn {
      padding: 8px 14px; border-radius: 8px; border: 1px solid rgba(255,255,255,0.2);
      background: #ef4444; color: #fff; font-size: 12.5px; font-weight: 700; cursor: pointer; text-decoration: none;
      display: inline-flex; align-items: center; gap: 6px;
    }
  </style>
</head>
<body>
  <div id="player"></div>
  <div id="tapToPlayOverlay">
    <div class="tap-play-btn">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><polygon points="5 3 19 12 5 21 5 3"/></svg>
      <span>클릭하여 유튜브 재생</span>
    </div>
  </div>
  <div id="ytFallbackBox"></div>
  <script>
    var player = null;
    var fallbackVideo = null;
    var fallbackHls = null;
    var slotIndex = ${safeSlot};
    var videoId = '${cleanVid}';
    var hlsJsUrl = ${JSON.stringify(hlsJsUrl)};
    var isReady = false;
    var isLooping = ${initialLoop ? 'true' : 'false'};
    var isPreloadOnly = ${initialPreload ? 'true' : 'false'};
    var isShortMode = ${isShortMode ? 'true' : 'false'};
    var playingNotified = false;
    var manualPaused = false;
    var playerInited = false;
    var errorTriggered = false;
    var timeTimer = null;
    var autoplayWatchdog = null;
    var tapRevealTimer = null;
    var initWatchdog = null;
    var tapOverlay = document.getElementById('tapToPlayOverlay');

    var pendingVolume = null;
    var pendingMuted = null;

    function postParent(payload) {
      try {
        payload.slotIndex = slotIndex;
        payload.slot = slotIndex;
        if (!payload.videoId) payload.videoId = videoId;
        window.parent.postMessage(payload, '*');
      } catch(e) {}
    }

    function hideTapOverlay() {
      if (autoplayWatchdog) { clearTimeout(autoplayWatchdog); autoplayWatchdog = null; }
      if (tapRevealTimer) { clearTimeout(tapRevealTimer); tapRevealTimer = null; }
      if (tapOverlay) tapOverlay.style.display = 'none';
    }

    function mapHeightToYTQuality(val) {
      var n = parseInt(val, 10);
      if (n >= 1080) return 'hd1080';
      if (n >= 720) return 'hd720';
      if (n >= 480) return 'large';
      if (n >= 360) return 'medium';
      return 'default';
    }

    if (tapOverlay) {
      tapOverlay.addEventListener('click', function() {
        manualPaused = false;
        hideTapOverlay();
        if (player) {
          try {
            if (typeof player.unMute === 'function') player.unMute();
            player.playVideo();
          } catch(e) {
            try { player.mute(); player.playVideo(); postParent({ type: 'yt_autoplay_muted' }); } catch(e2) {}
          }
        }
      });
    }

    function attemptAutoplay() {
      if (!player || !${autoplayVal} || errorTriggered) return;
      hideTapOverlay();
      try {
        var res = player.playVideo();
        if (res && typeof res.catch === 'function') {
          res.catch(function() {
            try {
              player.mute();
              player.playVideo();
              postParent({ type: 'yt_autoplay_muted' });
            } catch(e2) {}
          });
        }
      } catch(e) {
        try {
          player.mute();
          player.playVideo();
          postParent({ type: 'yt_autoplay_muted' });
        } catch(e2) {}
      }

      autoplayWatchdog = setTimeout(function() {
        if (!player || manualPaused || errorTriggered) return;
        try {
          var st = (typeof player.getPlayerState === 'function') ? player.getPlayerState() : -1;
          var cur = (typeof player.getCurrentTime === 'function') ? (player.getCurrentTime() || 0) : 0;
          if (cur > 0.05 || st === 1 || st === 3) {
            hideTapOverlay();
            return;
          }
          if (st === -1 || st === 5 || st === 2) {
            player.mute();
            player.playVideo();
            postParent({ type: 'yt_autoplay_muted' });
            tapRevealTimer = setTimeout(function() {
              if (!player || manualPaused || errorTriggered) return;
              try {
                var st2 = (typeof player.getPlayerState === 'function') ? player.getPlayerState() : -1;
                var cur2 = (typeof player.getCurrentTime === 'function') ? (player.getCurrentTime() || 0) : 0;
                if (cur2 < 0.05 && st2 !== 1 && st2 !== 3 && tapOverlay) {
                  tapOverlay.style.display = 'flex';
                  postParent({ type: 'yt_tap_required' });
                } else {
                  hideTapOverlay();
                }
              } catch(e) {}
            }, 1500);
          }
        } catch(e) {}
      }, 800);
    }

    var nativeCaptionsEnabled = false;
    var nativeCaptionsLang = 'ko';
    function applyCaptionState() {
      if (fallbackVideo && fallbackVideo.textTracks) {
        try {
          for (var ti = 0; ti < fallbackVideo.textTracks.length; ti++) {
            fallbackVideo.textTracks[ti].mode = nativeCaptionsEnabled ? 'showing' : 'disabled';
          }
        } catch(e) {}
      }
      if (d.action === 'mute') pendingMuted = true;
      else if (d.action === 'unmute') pendingMuted = false;
      else if (d.action === 'setVolume') {
        var reqVol = (typeof d.volume === 'number') ? d.volume : d.value;
        if (typeof reqVol === 'number' && !isNaN(reqVol)) {
          pendingVolume = Math.max(0, Math.min(100, Math.round(reqVol)));
          pendingMuted = (pendingVolume <= 0);
        }
      }

      if (!player) return;
      try {
        if (nativeCaptionsEnabled) {
          if (typeof player.loadModule === 'function') player.loadModule('captions');
          if (typeof player.setOption === 'function') {
            player.setOption('captions', 'track', { languageCode: nativeCaptionsLang || 'ko' });
          }
        } else {
          if (typeof player.setOption === 'function') {
            player.setOption('captions', 'track', {});
            player.setOption('cc', 'track', {});
          }
          if (typeof player.unloadModule === 'function') {
            player.unloadModule('captions');
            player.unloadModule('cc');
          }
        }
      } catch(e) {}
    }

    function createYtPlayer() {
      if (playerInited || !window.YT || typeof window.YT.Player !== 'function') return;
      playerInited = true;
      if (initWatchdog) { clearTimeout(initWatchdog); initWatchdog = null; }

      var pVars = {
        autoplay: ${autoplayVal},
        controls: 0,
        disablekb: 1,
        fs: isShortMode ? 0 : 1,
        hl: 'ko',
        modestbranding: 1,
        rel: 0,
        iv_load_policy: 3,
        cc_load_policy: 0,
        playsinline: 1,
        enablejsapi: 1,
        origin: '${safeOrigin}'
      };
      if (${startSecVal} > 0) pVars.start = ${startSecVal};

      player = new YT.Player('player', {
        width: '100%',
        height: '100%',
        host: 'https://www.youtube.com',
        videoId: videoId,
        playerVars: pVars,
        events: {
          onReady: function() {
            isReady = true;
            applyCaptionState();
            startTimeTracker();
            if (isPreloadOnly) {
              try {
                player.mute();
                player.playVideo();
              } catch (_) {}
              postParent({ type: 'yt_preloaded' });
              return;
            }
            try {
              if (pendingMuted === true) {
                player.mute();
              } else {
                if (typeof player.unMute === 'function') player.unMute();
                if (pendingVolume !== null && typeof player.setVolume === 'function') player.setVolume(pendingVolume);
              }
            } catch (_) {}
            postParent({ type: 'yt_ready' });
            attemptAutoplay();
          },
          onApiChange: function() {
            applyCaptionState();
          },
          onStateChange: function(e) {
            if (isPreloadOnly) {
              if (e.data === YT.PlayerState.PLAYING) {
                try {
                  player.pauseVideo();
                  player.seekTo(0, true);
                } catch (_) {}
                postParent({ type: 'yt_preloaded' });
              }
              return;
            }
            var stateName = 'unknown';
            var cur = 0, dur = 0;
            try { cur = player.getCurrentTime() || 0; dur = player.getDuration() || 0; } catch(_) {}
            if (e.data === YT.PlayerState.PLAYING) {
              stateName = 'playing';
              manualPaused = false;
              hideTapOverlay();
              applyCaptionState();
              if (!playingNotified) {
                playingNotified = true;
                postParent({ type: 'yt_playing_started', currentTime: cur, duration: dur });
              }
              if (!nativeCaptionsEnabled) {
                setTimeout(applyCaptionState, 350);
              }
            } else if (e.data === YT.PlayerState.PAUSED) {
              stateName = 'paused';
            } else if (e.data === YT.PlayerState.BUFFERING) {
              stateName = 'buffering';
              hideTapOverlay();
              applyCaptionState();
            } else if (e.data === YT.PlayerState.ENDED) {
              if (isLooping && player) {
                try { player.seekTo(0, true); player.playVideo(); return; } catch(err) {}
              }
              stateName = 'ended';
              postParent({ type: 'yt_ended' });
            }
            postParent({ type: 'yt_statechange', state: stateName, currentTime: cur, duration: dur });
          },
          onError: function(e) {
            errorTriggered = true;
            hideTapOverlay();
            tryDirectStreamFallback(e.data);
          }
        }
      });
    }

    function fetchJsonTimeout(url, ms) {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var t = ctrl ? setTimeout(function() { ctrl.abort(); }, ms || 5500) : null;
      return fetch(url, { credentials: 'omit', signal: ctrl ? ctrl.signal : undefined })
        .then(function(r) {
          if (t) clearTimeout(t);
          return r.ok ? r.json() : Promise.reject(r.status);
        }, function(err) {
          if (t) clearTimeout(t);
          return Promise.reject(err);
        });
    }

    async function resolveDirectStreamInfo(vid) {
      var encVid = encodeURIComponent(vid);
      var invBases = ['https://yt.chocolatemoo53.com'];
      try {
        var list = await fetchJsonTimeout('https://api.invidious.io/instances.json?sort_by=health', 3500);
        if (Array.isArray(list)) {
          for (var k = 0; k < list.length && invBases.length < 5; k++) {
            var info = list[k] && list[k][1];
            if (info && info.api && info.cors && info.uri && invBases.indexOf(info.uri) === -1) {
              invBases.push(info.uri);
            }
          }
        }
      } catch(e) {}

      for (var i = 0; i < invBases.length; i++) {
        try {
          var invData = await fetchJsonTimeout(invBases[i] + '/api/v1/videos/' + encVid, 4500);
          if (invData) {
            var fmts = Array.isArray(invData.formatStreams) ? invData.formatStreams : [];
            var mp4Inv = fmts.find(function(x) { return x.url && (x.type || '').indexOf('mp4') !== -1; }) || fmts.find(function(x) { return x.url; });
            if (mp4Inv && mp4Inv.url) return { url: mp4Inv.url, isHls: false };
            if (invData.hlsUrl) return { url: invData.hlsUrl, isHls: true };
          }
        } catch(e) {}
      }

      var pipedBases = ['https://api.piped.private.coffee', 'https://pipedapi.kavin.rocks', 'https://pipedapi.adminforge.de'];
      for (var j = 0; j < pipedBases.length; j++) {
        try {
          var pd = await fetchJsonTimeout(pipedBases[j] + '/streams/' + encVid, 4500);
          if (pd) {
            var vs = Array.isArray(pd.videoStreams) ? pd.videoStreams : [];
            var mp4 = vs.find(function(x) { return !x.videoOnly && x.url && (x.mimeType || '').indexOf('mp4') !== -1; }) || vs.find(function(x) { return !x.videoOnly && x.url; });
            if (mp4 && mp4.url) return { url: mp4.url, isHls: false };
            if (pd.hls) return { url: pd.hls, isHls: true };
          }
        } catch(e) {}
      }
      return null;
    }

    function attachFallbackVideoPlayer(streamInfo) {
      var hostEl = document.body;
      hostEl.innerHTML = '<video id="fallback-video" autoplay playsinline controls style="width:100%;height:100%;object-fit:contain;background:#000;"></video>';
      fallbackVideo = document.getElementById('fallback-video');
      fallbackVideo.loop = isLooping;

      var startPlay = function() {
        fallbackVideo.play().catch(function() {
          fallbackVideo.muted = true;
          fallbackVideo.play().catch(function(){});
          postParent({ type: 'yt_autoplay_muted' });
        });
      };

      if (streamInfo.isHls && !fallbackVideo.canPlayType('application/vnd.apple.mpegurl') && hlsJsUrl) {
        var sc = document.createElement('script');
        sc.src = hlsJsUrl;
        sc.onload = function() {
          if (window.Hls && window.Hls.isSupported()) {
            fallbackHls = new window.Hls({ enableWorker: false });
            fallbackHls.loadSource(streamInfo.url);
            fallbackHls.attachMedia(fallbackVideo);
            fallbackHls.on(window.Hls.Events.MANIFEST_PARSED, startPlay);
          } else {
            fallbackVideo.src = streamInfo.url;
            startPlay();
          }
        };
        sc.onerror = function() {
          fallbackVideo.src = streamInfo.url;
          startPlay();
        };
        document.head.appendChild(sc);
      } else {
        fallbackVideo.src = streamInfo.url;
        startPlay();
      }

      fallbackVideo.addEventListener('play', function() {
        var cur = fallbackVideo.currentTime || 0;
        var dur = fallbackVideo.duration || 0;
        if (!playingNotified) {
          playingNotified = true;
          postParent({ type: 'yt_playing_started', currentTime: cur, duration: dur });
        }
        postParent({ type: 'yt_statechange', state: 'playing', currentTime: cur, duration: dur });
      });
      fallbackVideo.addEventListener('pause', function() { if (!fallbackVideo.ended) postParent({ type: 'yt_statechange', state: 'paused', currentTime: fallbackVideo.currentTime || 0, duration: fallbackVideo.duration || 0 }); });
      fallbackVideo.addEventListener('ended', function() { postParent({ type: 'yt_statechange', state: 'ended', currentTime: fallbackVideo.duration || 0, duration: fallbackVideo.duration || 0 }); });
      isReady = true;
      startTimeTracker();
      postParent({ type: 'yt_ready' });
    }

    function tryDirectStreamFallback(errCode) {
      if (fallbackVideo) return;
      var fbBox = document.getElementById('ytFallbackBox');
      resolveDirectStreamInfo(videoId)
        .then(function(streamInfo) {
          if (!streamInfo || !streamInfo.url) throw new Error('no fallback stream');
          attachFallbackVideoPlayer(streamInfo);
        })
        .catch(function() {
          postParent({ type: 'yt_error', code: errCode, errorCode: errCode });
          if (fbBox) {
            fbBox.style.display = 'flex';
            fbBox.innerHTML =
              '<div style="font-size:13px;font-weight:700;">임베드 재생이 제한된 영상입니다. (오류 ' + errCode + ')</div>' +
              '<a class="yt-fb-btn" href="https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '" target="_blank" rel="noopener noreferrer">YouTube에서 직접 보기</a>';
          }
        });
    }

    function startTimeTracker() {
      if (timeTimer) clearInterval(timeTimer);
      timeTimer = setInterval(function() {
        if (isPreloadOnly) return;
        try {
          var cur = 0, dur = 0, isLive = false, st = -1;
          if (fallbackVideo) {
            cur = fallbackVideo.currentTime || 0;
            dur = fallbackVideo.duration || 0;
            if (!playingNotified && !fallbackVideo.paused && cur > 0.05) {
              playingNotified = true;
              postParent({ type: 'yt_playing_started', currentTime: cur, duration: dur });
            }
          } else if (player && typeof player.getCurrentTime === 'function') {
            cur = player.getCurrentTime() || 0;
            dur = player.getDuration() || 0;
            st = (typeof player.getPlayerState === 'function') ? player.getPlayerState() : -1;
            var vData = (typeof player.getVideoData === 'function') ? player.getVideoData() : null;
            isLive = Boolean(vData && vData.isLive) || (dur === 0 && st === 1);
            if (cur > 0.05 || st === 1 || st === 3) {
              hideTapOverlay();
            }
            if (!playingNotified && (cur > 0.08 || (st === 1 && cur >= 0.03))) {
              playingNotified = true;
              postParent({ type: 'yt_playing_started', currentTime: cur, duration: dur });
            }
          } else {
            return;
          }
          if ((dur > 0 && isFinite(dur)) || isLive) {
            postParent({ type: 'yt_timeupdate', currentTime: cur, duration: isLive ? 0 : dur, isLive: isLive });
          }
        } catch(err) {}
      }, 220);
    }

    window.addEventListener('mousemove', function() { postParent({ type: 'yt_mousemove' }); }, { passive: true });
    window.addEventListener('dblclick', function() { postParent({ type: 'yt_dblclick' }); });

    window.addEventListener('message', function(event) {
      var d = event.data;
      if (!d || typeof d !== 'object' || !d.action) return;
      if (typeof d.slotIndex === 'number') slotIndex = d.slotIndex;

      if (d.action === 'setLoop') { isLooping = !!d.loop; if (fallbackVideo) fallbackVideo.loop = isLooping; return; }
      if (d.action === 'setCaptions') {
        nativeCaptionsEnabled = !!d.enabled;
        if (d.lang) nativeCaptionsLang = d.lang;
        applyCaptionState();
        return;
      }

      if (fallbackVideo) {
        try {
          if (d.action === 'play') fallbackVideo.play().catch(function(){});
          else if (d.action === 'pause') fallbackVideo.pause();
          else if (d.action === 'togglePlay') { if (fallbackVideo.paused) fallbackVideo.play().catch(function(){}); else fallbackVideo.pause(); }
          else if (d.action === 'mute') fallbackVideo.muted = true;
          else if (d.action === 'unmute') fallbackVideo.muted = false;
          else if (d.action === 'setVolume') {
            var fv = (typeof d.volume === 'number') ? d.volume : d.value;
            if (typeof fv === 'number') { fallbackVideo.volume = Math.max(0, Math.min(1, fv / 100)); if (fv > 0) fallbackVideo.muted = false; }
          } else if (d.action === 'seek' || d.action === 'seekTo') {
            var fs = (typeof d.seconds === 'number') ? d.seconds : d.value;
            if (typeof fs === 'number') fallbackVideo.currentTime = fs;
          }
        } catch(e) {}
        return;
      }

      if (d.action === 'mute') pendingMuted = true;
      else if (d.action === 'unmute') pendingMuted = false;
      else if (d.action === 'setVolume') {
        var reqVol = (typeof d.volume === 'number') ? d.volume : d.value;
        if (typeof reqVol === 'number' && !isNaN(reqVol)) {
          pendingVolume = Math.max(0, Math.min(100, Math.round(reqVol)));
          pendingMuted = (pendingVolume <= 0);
        }
      }

      if (!player) return;
      try {
        if (d.action === 'activatePreloaded') {
          isPreloadOnly = false;
          manualPaused = false;
          errorTriggered = false;
          playingNotified = false;
          if (typeof d.loop === 'boolean') isLooping = d.loop;
          try {
            var pCur = (typeof player.getCurrentTime === 'function') ? (player.getCurrentTime() || 0) : 0;
            if (pCur > 0.35 && typeof player.seekTo === 'function') player.seekTo(0, true);
          } catch (_) {}
          if (d.muted) {
            player.mute();
          } else {
            player.unMute();
            if (typeof d.volume === 'number') player.setVolume(d.volume);
          }
          attemptAutoplay();
          postParent({ type: 'yt_ready' });
        } else if (d.action === 'play') {
          isPreloadOnly = false;
          manualPaused = false;
          player.playVideo();
        } else if (d.action === 'pause') {
          manualPaused = true;
          player.pauseVideo();
        } else if (d.action === 'togglePlay') {
          isPreloadOnly = false;
          var st = (typeof player.getPlayerState === 'function') ? player.getPlayerState() : -1;
          if (st === YT.PlayerState.PLAYING) { manualPaused = true; player.pauseVideo(); }
          else { manualPaused = false; player.playVideo(); }
        } else if (d.action === 'mute') {
          player.mute();
        } else if (d.action === 'unmute') {
          player.unMute();
        } else if (d.action === 'setVolume') {
          var rawVol = (typeof d.volume === 'number') ? d.volume : d.value;
          if (typeof rawVol === 'number' && !isNaN(rawVol)) {
            var vol = Math.max(0, Math.min(100, Math.round(rawVol)));
            player.setVolume(vol);
            if (vol <= 0) {
              player.mute();
            } else if (typeof player.isMuted === 'function' && player.isMuted()) {
              player.unMute();
            }
          }
        } else if (d.action === 'seek' || d.action === 'seekTo') {
          var sec = (typeof d.seconds === 'number') ? d.seconds : d.value;
          if (typeof sec === 'number') player.seekTo(sec, true);
        } else if (d.action === 'setQuality' || d.action === 'setPlaybackQuality') {
          var q = mapHeightToYTQuality(d.quality || d.value);
          if (typeof player.setPlaybackQuality === 'function') player.setPlaybackQuality(q);
        } else if (d.action === 'loadVideo' && d.videoId && typeof player.loadVideoById === 'function') {
          videoId = String(d.videoId);
          isPreloadOnly = false;
          manualPaused = false;
          errorTriggered = false;
          playingNotified = false;
          hideTapOverlay();
          var fbBoxReset = document.getElementById('ytFallbackBox');
          if (fbBoxReset) fbBoxReset.style.display = 'none';
          player.loadVideoById(videoId, d.startSeconds || 0);
        }
      } catch(e) {}
    });

    // 반드시 onYouTubeIframeAPIReady 정의 후 IFrame API 로드 (캐시 히트 시 콜백 누락 레이스 원천 차단)
    window.onYouTubeIframeAPIReady = function() {
      createYtPlayer();
    };
    initWatchdog = setTimeout(function() {
      if (!isReady && !errorTriggered) {
        errorTriggered = true;
        tryDirectStreamFallback('INIT_TIMEOUT');
      }
    }, 9000);

    if (window.YT && typeof window.YT.Player === 'function') {
      createYtPlayer();
    } else if (window.YT && typeof window.YT.ready === 'function') {
      window.YT.ready(createYtPlayer);
    } else {
      var ytApiScript = document.createElement('script');
      ytApiScript.src = 'https://www.youtube.com/iframe_api';
      ytApiScript.onerror = function() {
        if (!errorTriggered) {
          errorTriggered = true;
          tryDirectStreamFallback('API_LOAD_FAIL');
        }
      };
      document.head.appendChild(ytApiScript);
    }
  </script>
</body>
</html>`;
  }

  // ================= API Virtual Router =================
  async function handleVirtualApi(urlStr, options = {}) {
    const urlObj = new URL(urlStr, window.location.origin);
    const path = urlObj.pathname;
    const method = (options.method || 'GET').toUpperCase();
    let bodyObj = {};
    let bodyBlob = null;
    if (options.body) {
      if (typeof options.body === 'string') {
        try { bodyObj = JSON.parse(options.body); } catch (e) {}
      } else if (typeof Blob !== 'undefined' && options.body instanceof Blob) {
        bodyBlob = options.body;
      }
    }

    // 1. System / Status
    if (path === '/api/health') return jsonResp({ status: 'ok', webMode: true });
    if (path === '/api/system/version') return jsonResp({ success: true, version: '1.4.0', webMode: true });
    if (path.startsWith('/api/system/update')) {
      return jsonResp({ success: true, hasUpdate: false, has_update: false, localVersion: '1.4.0', remoteVersion: '1.4.0', current_version: '1.4.0', latest_version: '1.4.0', webMode: true });
    }
    if (path === '/api/network/config') return jsonResp({ success: true, config: { use_cloudflare: false } });
    if (path.startsWith('/api/user/')) {
      if (path === '/api/user/status') return jsonResp({ loggedIn: false, webMode: true });
      if (path === '/api/user/following-lives') return jsonResp({ success: true, lives: [] });
      if (path === '/api/user/following-channels') return jsonResp({ success: true, channels: [] });
      if (path === '/api/user/following-ids') return jsonResp({ success: true, followingIds: [] });
      if (path === '/api/user/logpower/status') return jsonResp({ success: false, has_cookies: false });
      return jsonResp({ success: true });
    }
    if (path.startsWith('/api/diagnostics')) return jsonResp({ success: true, logs: [] });

    // 2. Chzzk Lives List (SWR 즉시 반환 + 백그라운드 최신화, 수동 새로고침 시 즉시 갱신)
    if (path === '/api/lives') {
      const sortType = urlObj.searchParams.get('sortType') || 'POPULAR';
      const keyword = (urlObj.searchParams.get('keyword') || '').toLowerCase();
      const now = Date.now();
      const isManualRefresh = (now - lastManualRefreshClickTs) < 2500 || urlObj.searchParams.get('force') === '1';
      const ageMs = now - cachedLivesTs;

      const parseLiveItems = (items) => {
        const seen = new Set();
        const out = [];
        for (const item of items) {
          const ch = item.channel || {};
          if (!ch.channelId || seen.has(ch.channelId)) continue;
          seen.add(ch.channelId);
          let thumb = item.liveImageUrl || item.defaultThumbnailImageUrl || '';
          if (thumb.includes('{type}')) thumb = thumb.replace('{type}', '720');
          const avatar = ch.channelImageUrl || './static/img/favicon.png';
          if (!thumb) thumb = avatar;
          out.push({
            liveId: item.liveId,
            channelId: ch.channelId,
            channelName: sanitizeText(ch.channelName || '스트리머'),
            channelImageUrl: avatar,
            verifiedMark: Boolean(ch.verifiedMark),
            liveTitle: sanitizeText(item.liveTitle || ''),
            categoryType: item.liveCategory,
            categoryValue: sanitizeText(item.liveCategoryValue || '기타'),
            userCount: item.concurrentUserCount || 0,
            thumbUrl: thumb,
            openDate: item.openDate || ''
          });
        }
        return out;
      };

      const fetchLivesPages = async () => {
        const page1 = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/lives?size=50&sortType=${sortType}`);
        const c1 = (page1 && page1.content) || {};
        let allItems = Array.isArray(c1.data) ? [...c1.data] : [];
        const nextObj = c1.page && c1.page.next;
        if (nextObj && nextObj.liveId != null) {
          try {
            const p2Url = `https://api.chzzk.naver.com/service/v1/lives?size=50&sortType=${sortType}&concurrentUserCount=${encodeURIComponent(nextObj.concurrentUserCount ?? '')}&liveId=${encodeURIComponent(nextObj.liveId)}`;
            const page2 = await proxyFetchJson(p2Url);
            const items2 = page2 && page2.content && Array.isArray(page2.content.data) ? page2.content.data : [];
            if (items2.length > 0) allItems = allItems.concat(items2);
          } catch (_) {}
        }
        return parseLiveItems(allItems);
      };

      const filterLives = (list) => {
        if (!keyword) return list;
        return list.filter(l =>
          l.channelName.toLowerCase().includes(keyword) ||
          l.liveTitle.toLowerCase().includes(keyword) ||
          l.categoryValue.toLowerCase().includes(keyword)
        );
      };

      // 캐시가 10분 이내이고 수동 새로고침이 아니면 1ms 즉시 반환 + 25초 초과 시 백그라운드 갱신
      if (!isManualRefresh && !keyword && cachedLivesList.length > 0 && ageMs < 600000) {
        if (ageMs >= 25000 && !bgLivesRefreshInFlight) {
          bgLivesRefreshInFlight = true;
          fetchLivesPages()
            .then((freshLives) => {
              if (freshLives.length > 0) {
                cachedLivesList = freshLives;
                cachedLivesTs = Date.now();
                lsSet('cached_lives', { ts: cachedLivesTs, lives: freshLives.slice(0, 80) });
                if (window.app && !window.app.searchKeyword && !window.app.selectedCategory) {
                  window.app.lives = freshLives;
                  window.app.renderCategoryChips();
                  window.app.filterAndRenderLives();
                }
              }
            })
            .catch(() => {})
            .finally(() => { bgLivesRefreshInFlight = false; });
        }
        return jsonResp({ success: true, total: cachedLivesList.length, lives: cachedLivesList, cached: true });
      }

      try {
        let lives = await fetchLivesPages();
        if (lives.length > 0) {
          cachedLivesList = lives;
          cachedLivesTs = now;
          lsSet('cached_lives', { ts: now, lives: lives.slice(0, 80) });
        }
        lives = filterLives(lives);
        return jsonResp({ success: true, total: lives.length, lives });
      } catch (e) {
        if (cachedLivesList.length > 0) {
          const fallbackLives = filterLives(cachedLivesList);
          return jsonResp({ success: true, total: fallbackLives.length, lives: fallbackLives, cached: true });
        }
        return jsonResp({ success: false, error: '치지직 방송 목록을 불러오지 못했습니다. (잠시 후 새로고침해 주세요)', lives: [] });
      }
    }

    // 3. Chzzk Live Detail (25초 캐시 + 프리페치 히트)
    if (path.startsWith('/api/live/')) {
      const channelId = path.split('/').pop();
      const detail = await fetchLiveDetailCached(channelId);
      return jsonResp(detail);
    }

    // 4. Chzzk Channel Search & Info & Clips & Videos
    if (path === '/api/channels/search') {
      const kw = urlObj.searchParams.get('keyword') || '';
      const size = urlObj.searchParams.get('size') || 25;
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/search/channels?keyword=${encodeURIComponent(kw)}&size=${size}`);
        const raw = (data && data.content && data.content.data) || [];
        const channels = raw.map(item => {
          const ch = item.channel || {};
          return {
            channelId: ch.channelId,
            channelName: sanitizeText(ch.channelName),
            channelImageUrl: ch.channelImageUrl || './static/img/favicon.png',
            verifiedMark: Boolean(ch.verifiedMark),
            followerCount: ch.followerCount || 0,
            openLive: Boolean(ch.openLive)
          };
        });
        return jsonResp({ success: true, channels });
      } catch (e) {
        return jsonResp({ success: false, channels: [] });
      }
    }

    const normalizeClipItem = (item, fallbackChannel = null) => {
      let thumb = (item && item.thumbnailImageUrl) || '';
      if (thumb.includes('{type}')) thumb = thumb.replace('{type}', '720');
      const ownerCh = (item && item.ownerChannel) || fallbackChannel || {};
      const chId = (item && item.ownerChannelId) || ownerCh.channelId || (fallbackChannel && fallbackChannel.channelId) || '';
      let chName = ownerCh.channelName || (item && item.channelName) || (item && item.streamerName) || '';
      let chImg = ownerCh.channelImageUrl || (item && item.channelImageUrl) || '';
      if (!chName && chId) {
        const bmMatch = lsGet('bookmarks', []).find(b => b.channelId === chId);
        if (bmMatch) {
          chName = bmMatch.channelName || '';
          if (!chImg) chImg = bmMatch.channelImageUrl || '';
        }
      }
      return {
        clipUID: item.clipUID,
        videoId: item.videoId,
        clipTitle: sanitizeText(item.clipTitle || '무제 클립'),
        ownerChannelId: chId,
        channelName: sanitizeText(chName || '치지직 스트리머'),
        channelImageUrl: chImg || './static/img/favicon.png',
        ownerChannel: {
          channelId: chId,
          channelName: sanitizeText(chName || '치지직 스트리머'),
          channelImageUrl: chImg || './static/img/favicon.png'
        },
        thumbnailImageUrl: thumb || './static/img/favicon.png',
        categoryType: item.categoryType || '',
        clipCategory: sanitizeText(item.clipCategory || ''),
        duration: item.duration || 0,
        readCount: item.readCount || 0,
        createdDate: item.createdDate || ''
      };
    };

    if (path === '/api/clips/feed') {
      const next = urlObj.searchParams.get('next') || '';
      const filterType = urlObj.searchParams.get('filterType') || 'WITHIN_1_DAY';
      const orderType = urlObj.searchParams.get('orderType') || 'POPULAR';
      const includeBookmarks = urlObj.searchParams.get('includeBookmarks') !== '0';
      try {
        const recUrl = `https://api.chzzk.naver.com/service/v1/home/recommended/clips?next=${encodeURIComponent(next)}&filterType=${encodeURIComponent(filterType)}&orderType=${encodeURIComponent(orderType)}`;
        const promises = [proxyFetchJson(recUrl).catch(() => null)];

        const bms = lsGet('bookmarks', []);
        if (!next && includeBookmarks && Array.isArray(bms) && bms.length > 0) {
          const pickedBms = bms.slice().sort(() => 0.5 - Math.random()).slice(0, 4);
          pickedBms.forEach(bm => {
            if (!bm || !bm.channelId) return;
            promises.push(
              proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${encodeURIComponent(bm.channelId)}/clips?size=6&sortType=RECENT`)
                .then(d => ({ bm, data: d }))
                .catch(() => null)
            );
          });
        }

        const results = await Promise.all(promises);
        const recRes = results[0];
        const recContent = (recRes && recRes.content) || {};
        const recRaw = Array.isArray(recContent.data) ? recContent.data : [];
        const nextCursor = (recContent.page && recContent.page.next && (recContent.page.next.next || recContent.page.next.clipUID)) || '';

        const bmClips = [];
        for (let idx = 1; idx < results.length; idx++) {
          const entry = results[idx];
          const rawList = (entry && entry.data && entry.data.content && entry.data.content.data) || [];
          rawList.slice(0, 3).forEach(c => bmClips.push(normalizeClipItem(c, entry.bm)));
        }

        const merged = [];
        const seen = new Set();
        const pushUnique = (c) => {
          if (!c || !c.clipUID || seen.has(c.clipUID)) return;
          seen.add(c.clipUID);
          merged.push(c);
        };

        const recMapped = recRaw.map(c => normalizeClipItem(c));
        // Interleave bookmarked streamer clips + global popular discovery clips on initial load
        const maxLen = Math.max(recMapped.length, bmClips.length);
        for (let k = 0; k < maxLen; k++) {
          if (k < recMapped.length) pushUnique(recMapped[k]);
          if (k % 3 === 1 && bmClips.length > 0) {
            pushUnique(bmClips.shift());
          }
        }
        bmClips.forEach(pushUnique);

        return jsonResp({
          success: true,
          clips: merged,
          nextCursor,
          filterType
        });
      } catch (e) {
        return jsonResp({ success: false, error: '추천 클립 피드를 불러오지 못했습니다.', clips: [], nextCursor: '' });
      }
    }

    if (path.startsWith('/api/channels/') && path.endsWith('/clips')) {
      const cid = decodeURIComponent(path.split('/')[3] || '');
      const sortType = urlObj.searchParams.get('sortType') || urlObj.searchParams.get('sort_type') || urlObj.searchParams.get('orderType') || 'POPULAR';
      const size = Math.min(50, Math.max(1, parseInt(urlObj.searchParams.get('size') || '24', 10) || 24));
      const clipUIDCursor = urlObj.searchParams.get('clipUID') || '';
      try {
        const cursorQs = clipUIDCursor ? `&clipUID=${encodeURIComponent(clipUIDCursor)}` : '';
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${cid}/clips?size=${size}&sortType=${sortType}${cursorQs}`);
        const content = (data && data.content) || {};
        const raw = content.data || [];
        const clips = raw.map(item => normalizeClipItem(item, { channelId: cid }));
        const nextCursor = (content.page && content.page.next && content.page.next.clipUID) || '';
        return jsonResp({ success: true, total: clips.length, clips, nextCursor });
      } catch (e) {
        return jsonResp({ success: false, error: '클립 목록을 불러올 수 없습니다.', clips: [], nextCursor: '' });
      }
    }

    if (path.startsWith('/api/channels/') && path.endsWith('/videos')) {
      const cid = decodeURIComponent(path.split('/')[3] || '');
      const sortType = urlObj.searchParams.get('sortType') || urlObj.searchParams.get('sort_type') || 'LATEST';
      const page = parseInt(urlObj.searchParams.get('page') || '0', 10) || 0;
      const size = Math.min(50, Math.max(1, parseInt(urlObj.searchParams.get('size') || '24', 10) || 24));
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${cid}/videos?size=${size}&page=${page}&sortType=${sortType}`);
        const content = (data && data.content) || {};
        const raw = Array.isArray(content.data) ? content.data : [];
        const videos = raw.map(v => {
          const durSec = Math.max(0, Math.floor(Number(v.duration || 0)));
          const hrs = Math.floor(durSec / 3600);
          const mins = Math.floor((durSec % 3600) / 60);
          const secs = durSec % 60;
          const durText = hrs > 0
            ? `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
            : `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
          let thumb = v.thumbnailImageUrl || '';
          if (thumb.includes('{type}')) thumb = thumb.replace('{type}', '720');
          return {
            videoNo: v.videoNo,
            videoId: v.videoId,
            videoTitle: sanitizeText(v.videoTitle || '무제 다시보기'),
            videoType: v.videoType || 'REPLAY',
            duration: durSec,
            durationText: durText,
            thumbnailImageUrl: thumb || './static/img/favicon.png',
            readCount: v.readCount || 0,
            publishDate: v.publishDate || '',
            categoryValue: sanitizeText(v.videoCategoryValue || '기타'),
            channel: v.channel || {}
          };
        });
        return jsonResp({ success: true, videos, total: content.totalCount || videos.length });
      } catch (e) {
        return jsonResp({ success: false, error: '다시보기 목록을 불러올 수 없습니다.', videos: [] });
      }
    }

    // 4-B. Chzzk VOD Replay Playback & Chats + Clip Playback & Download
    const resolveClipPlayback = async (clipUID) => {
      const piData = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/play-info/clip/${encodeURIComponent(clipUID)}`);
      const content = (piData && piData.content) || {};
      const videoId = content.videoId;
      const inKey = content.inKey;
      const clipTitle = sanitizeText(content.contentTitle || 'clip');
      if (!videoId || !inKey) {
        return { success: false, error: '클립 재생 키를 찾을 수 없습니다.' };
      }
      const vodData = await fetchVodPlayJson(`https://apis.naver.com/neonplayer/vodplay/v1/playback/${encodeURIComponent(videoId)}?key=${encodeURIComponent(inKey)}`);
      const periods = (vodData && vodData.period) || [];
      if (!periods.length) {
        return { success: false, error: '비디오 스트림 트랙이 비어있습니다.' };
      }
      const mp4Tracks = [];
      const hlsTracks = [];
      const adsets = periods[0].adaptationSet || [];
      for (const ad of adsets) {
        const mime = ad.mimeType || '';
        for (const rep of (ad.representation || [])) {
          const baseArr = rep.baseURL || [];
          const urlVal = baseArr[0] && baseArr[0].value ? baseArr[0].value : '';
          if (!urlVal) continue;
          const info = {
            id: rep.id || '',
            bandwidth: rep.bandwidth || 0,
            width: rep.width,
            height: rep.height,
            label: formatTrackQualityLabel(rep),
            url: urlVal
          };
          if (mime.includes('video/mp4') || urlVal.endsWith('.mp4') || urlVal.includes('.mp4?')) {
            mp4Tracks.push(info);
          } else if (mime.includes('video') || mime.includes('mpegurl') || urlVal.includes('.m3u8')) {
            hlsTracks.push(info);
          }
        }
      }
      mp4Tracks.sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
      hlsTracks.sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
      const primaryMp4Url = mp4Tracks[0] ? mp4Tracks[0].url : (hlsTracks[0] ? hlsTracks[0].url : '');
      if (!primaryMp4Url) {
        return { success: false, error: '클립 스트림 URL을 찾을 수 없습니다.' };
      }
      return {
        success: true,
        clipUID,
        videoId,
        clipTitle,
        primaryMp4Url,
        mp4Tracks,
        hlsTracks
      };
    };

    if (path.startsWith('/api/clips/') && path.endsWith('/playback')) {
      const clipUID = decodeURIComponent(path.split('/')[3] || '');
      try {
        return jsonResp(await resolveClipPlayback(clipUID));
      } catch (e) {
        return jsonResp({ success: false, error: '클립 재생 정보를 불러오지 못했습니다.' });
      }
    }

    if (path.startsWith('/api/clips/') && path.endsWith('/comments')) {
      const clipUID = decodeURIComponent(path.split('/')[3] || '');
      const pageNum = Math.max(1, parseInt(urlObj.searchParams.get('page') || '1', 10) || 1);
      try {
        const [detailRes, cboxRes] = await Promise.all([
          proxyFetchJson(`https://api.chzzk.naver.com/service/v1/clips/${encodeURIComponent(clipUID)}/detail?optionalProperties=COMMENT&optionalProperties=OWNER_CHANNEL`).catch(() => null),
          proxyFetchJsonOrJsonp(`https://apis.naver.com/commentBox/cbox/web_naver_list_jsonp.json?ticket=chzzkclip&pool=cbox12&objectId=clip_${encodeURIComponent(clipUID)}&lang=ko&pageSize=20&page=${pageNum}&templateId=main`).catch(() => null)
        ]);
        const det = (detailRes && detailRes.content) || {};
        const opt = det.optionalProperty || {};
        const ownerCh = opt.ownerChannel || null;

        let rawList = (cboxRes && cboxRes.success && cboxRes.result && Array.isArray(cboxRes.result.commentList))
          ? cboxRes.result.commentList
          : null;
        if (!rawList) {
          const rollRes = await proxyFetchJsonOrJsonp(`https://apis.naver.com/clip-viewer-web/cbox/web_naver_rolling_cached_json?objectId=clip_${encodeURIComponent(clipUID)}&ticket=chzzkclip&pool=cbox12&templateId=main&lang=ko&rollingType=MANAGER_LIKE`).catch(() => null);
          if (rollRes && rollRes.result && Array.isArray(rollRes.result.comments)) {
            rawList = rollRes.result.comments;
          }
        }
        const comments = (rawList || []).map(c => ({
          commentNo: c.commentNo || '',
          userName: sanitizeText(c.userName || c.maskedUserId || '익명'),
          profileUrl: c.profileImageUrl || './static/img/favicon.png',
          contents: sanitizeText(c.contents || ''),
          regTime: c.regTime ? String(c.regTime).slice(0, 16).replace('T', ' ') : '',
          likeCount: c.sympathyCount || 0,
          replyCount: c.replyCount || 0
        }));
        const totalCount = (cboxRes && cboxRes.result && cboxRes.result.count && typeof cboxRes.result.count.comment === 'number')
          ? cboxRes.result.count.comment
          : (typeof opt.commentCount === 'number' ? opt.commentCount : comments.length);

        return jsonResp({
          success: true,
          clipUID,
          totalCount,
          ownerChannel: ownerCh ? {
            channelId: ownerCh.channelId || '',
            channelName: sanitizeText(ownerCh.channelName || ''),
            channelImageUrl: ownerCh.channelImageUrl || './static/img/favicon.png'
          } : null,
          comments,
          cboxAuthRestricted: Boolean(cboxRes && cboxRes.code === '3999'),
          commentUrl: `https://chzzk.naver.com/clips/${encodeURIComponent(clipUID)}`
        });
      } catch (e) {
        return jsonResp({
          success: false,
          comments: [],
          totalCount: 0,
          commentUrl: `https://chzzk.naver.com/clips/${encodeURIComponent(clipUID)}`
        });
      }
    }

    if (path === '/api/clips/download' && method === 'POST') {
      const clipUID = bodyObj.clip_uid || bodyObj.clipUID || '';
      if (!clipUID) return jsonResp({ success: false, error: '클립 ID가 없습니다.' });
      try {
        const pb = await resolveClipPlayback(clipUID);
        const dlUrl = bodyObj.url || (pb && pb.primaryMp4Url) || '';
        if (!dlUrl) {
          return jsonResp({ success: false, error: (pb && pb.error) || '클립 다운로드 URL을 찾을 수 없습니다.' });
        }
        const safeTitle = ((pb && pb.clipTitle) || bodyObj.title || clipUID).replace(/[\\/*?:"<>|]/g, '_').slice(0, 50);
        const filename = `clip_${safeTitle}_${clipUID}.mp4`;

        if (window.AndroidChzzk && typeof window.AndroidChzzk.downloadClipNative === 'function') {
          const nativeRes = await androidDownloadClipAsync(dlUrl, filename);
          if (nativeRes && nativeRes.success) {
            return jsonResp(nativeRes);
          }
          return jsonResp({ success: false, error: (nativeRes && nativeRes.error) || '안드로이드 클립 저장 실패' });
        }

        // Static Web: try direct Blob fetch for smooth Save As download, fallback to <a download>
        try {
          const blobRes = await fetchWithTimeout(dlUrl, { credentials: 'omit' }, 18000);
          if (blobRes.ok) {
            const blob = await blobRes.blob();
            const blobUrl = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = blobUrl;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 15000);
            return jsonResp({ success: true, filename, filePath: blobUrl, fileSize: blob.size });
          }
        } catch (_) {}

        try {
          const a = document.createElement('a');
          a.href = dlUrl;
          a.download = filename;
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        } catch (_) {}
        return jsonResp({
          success: true,
          filename,
          filePath: dlUrl,
          fileSize: 0
        });
      } catch (e) {
        return jsonResp({ success: false, error: '클립 다운로드 중 오류가 발생했습니다.' });
      }
    }

    if (path === '/api/clips/prepare-editor' && method === 'POST') {
      const clipUID = bodyObj.clip_uid || bodyObj.clipUID || '';
      const rawUrl = bodyObj.url || '';
      const clipTitle = sanitizeText(bodyObj.title || clipUID || 'clip');
      if (!clipUID && !rawUrl) return jsonResp({ success: false, error: '클립 정보가 없습니다.' });
      try {
        let targetUrl = rawUrl;
        let resolvedTitle = clipTitle;
        if (!targetUrl && clipUID) {
          const pb = await resolveClipPlayback(clipUID);
          if (!pb.success || !pb.primaryMp4Url) {
            return jsonResp({ success: false, error: pb.error || '클립 스트림을 가져올 수 없습니다.' });
          }
          targetUrl = pb.primaryMp4Url;
          if (pb.clipTitle) resolvedTitle = pb.clipTitle;
        }
        const safeName = `${resolvedTitle.replace(/[\\/*?:"<>|]/g, '_').slice(0, 48)}_${clipUID || 'clip'}.mp4`;

        if (window.AndroidChzzk && typeof window.AndroidChzzk.downloadClipNative === 'function') {
          const nativeRes = await androidDownloadClipAsync(targetUrl, safeName);
          if (nativeRes && nativeRes.success) {
            return jsonResp(nativeRes);
          }
        }

        let finalPath = targetUrl;
        let finalSize = 0;
        try {
          const blobRes = await fetchWithTimeout(targetUrl, { credentials: 'omit' }, 15000);
          if (blobRes.ok) {
            const blob = await blobRes.blob();
            finalPath = URL.createObjectURL(blob);
            finalSize = blob.size;
          }
        } catch (_) {}

        if (!webCompletedClips.some(x => x.path === finalPath)) {
          webCompletedClips.unshift({
            name: safeName,
            path: finalPath,
            size: finalSize,
            modified: Date.now() / 1000
          });
        }
        return jsonResp({ success: true, filename: safeName, filePath: finalPath, fileSize: finalSize });
      } catch (e) {
        return jsonResp({ success: false, error: '에디터로 클립을 전달하지 못했습니다.' });
      }
    }

    if (path.startsWith('/api/videos/') && path.endsWith('/playback')) {
      const videoNo = decodeURIComponent(path.split('/')[3] || '');
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v2/videos/${encodeURIComponent(videoNo)}`);
        const content = (data && data.content) || {};
        const videoId = content.videoId;
        const inKey = content.inKey;
        const videoTitle = sanitizeText(content.videoTitle || '다시보기');
        const duration = content.duration || 0;
        const channel = content.channel || {};

        if (content.liveRewindPlaybackJson) {
          try {
            const rewindObj = typeof content.liveRewindPlaybackJson === 'string'
              ? JSON.parse(content.liveRewindPlaybackJson)
              : content.liveRewindPlaybackJson;
            const mediaList = rewindObj.media || [];
            for (const m of mediaList) {
              const mPath = m.path || '';
              if (mPath) {
                const qualities = (m.encodingTrack || []).map(t => ({
                  quality: t.encodingTrackId || `${t.videoHeight || 1080}p`,
                  height: t.videoHeight || 0,
                  width: t.videoWidth || 0,
                  bandwidth: t.videoBitRate || 0,
                  url: mPath
                })).sort((a, b) => (b.height || 0) - (a.height || 0));
                return jsonResp({
                  success: true,
                  videoNo,
                  videoId,
                  videoTitle,
                  duration,
                  channel,
                  streamUrl: mPath,
                  isHls: true,
                  qualities
                });
              }
            }
          } catch (_) {}
        }

        if (videoId && inKey) {
          const neonData = await fetchVodPlayJson(`https://apis.naver.com/neonplayer/vodplay/v1/playback/${encodeURIComponent(videoId)}?key=${encodeURIComponent(inKey)}`);
          const periods = (neonData && neonData.period) || [];
          if (periods.length) {
            const mp4Qualities = [];
            const hlsQualities = [];
            for (const ad of (periods[0].adaptationSet || [])) {
              const mime = ad.mimeType || '';
              for (const rep of (ad.representation || [])) {
                const baseArr = rep.baseURL || [];
                const urlVal = baseArr[0] && baseArr[0].value ? baseArr[0].value : '';
                if (!urlVal) continue;
                const qObj = {
                  quality: `${rep.height || '1080'}p`,
                  height: rep.height || 0,
                  width: rep.width || 0,
                  bandwidth: rep.bandwidth || 0,
                  url: urlVal
                };
                if (mime === 'video/mp4' || urlVal.includes('.mp4')) {
                  mp4Qualities.push(qObj);
                } else if (mime.includes('video') || urlVal.includes('.m3u8')) {
                  hlsQualities.push(qObj);
                }
              }
            }
            mp4Qualities.sort((a, b) => (b.height || 0) - (a.height || 0));
            hlsQualities.sort((a, b) => (b.height || 0) - (a.height || 0));
            const useList = mp4Qualities.length > 0 ? mp4Qualities : hlsQualities;
            const streamUrl = useList[0] ? useList[0].url : '';
            if (streamUrl) {
              return jsonResp({
                success: true,
                videoNo,
                videoId,
                videoTitle,
                duration,
                channel,
                streamUrl,
                isHls: mp4Qualities.length === 0 || streamUrl.includes('.m3u8'),
                qualities: useList
              });
            }
          }
        }
        return jsonResp({ success: false, error: '재생 가능한 다시보기 스트림을 찾을 수 없습니다.' });
      } catch (e) {
        return jsonResp({ success: false, error: '다시보기 재생 주소를 불러오지 못했습니다.' });
      }
    }

    if (path.startsWith('/api/videos/') && path.endsWith('/chats')) {
      const videoNo = decodeURIComponent(path.split('/')[3] || '');
      const pmt = urlObj.searchParams.get('playerMessageTime') || 0;
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/videos/${encodeURIComponent(videoNo)}/chats?playerMessageTime=${encodeURIComponent(pmt)}`);
        const c = (data && data.content) || {};
        return jsonResp({
          success: true,
          videoNo,
          videoChats: c.videoChats || [],
          nextPlayerMessageTime: c.nextPlayerMessageTime ?? null,
          previousPlayerMessageTime: c.previousPlayerMessageTime ?? null
        });
      } catch (e) {
        return jsonResp({ success: false, videoChats: [] });
      }
    }

    if (path.startsWith('/api/channels/')) {
      const cid = path.split('/').pop();
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${cid}`);
        const c = (data && data.content) || {};
        return jsonResp({
          success: true,
          channelId: c.channelId,
          channelName: sanitizeText(c.channelName),
          channelImageUrl: c.channelImageUrl || './static/img/favicon.png',
          followerCount: c.followerCount || 0,
          openLive: Boolean(c.openLive),
          description: sanitizeText(c.channelDescription || '')
        });
      } catch (e) {
        return jsonResp({ success: false });
      }
    }

    // 5. Chzzk Chat Token & Emoji (토큰 30초 / 이모티콘 5분 캐시)
    if (path.startsWith('/api/chat/') && path.endsWith('/access')) {
      const cid = path.split('/')[3];
      let chatCid = urlObj.searchParams.get('chat_channel_id') || channelChatIdMap[cid];
      const cachedTok = chatAccessCache[cid];
      if (cachedTok && (Date.now() - cachedTok.ts) < 30000) {
        return jsonResp(cachedTok.data);
      }
      try {
        if (!chatCid) {
          const ld = await proxyFetchJson(`https://api.chzzk.naver.com/service/v2/channels/${cid}/live-detail`);
          chatCid = ld && ld.content && ld.content.chatChannelId;
          if (chatCid) channelChatIdMap[cid] = chatCid;
        }
        if (!chatCid) return jsonResp({ success: false, error: '채팅 채널 ID 없음' });
        const tkData = await proxyFetchJson(`https://comm-api.game.naver.com/nng_main/v1/chats/access-token?channelId=${chatCid}&chatType=STREAMING`);
        const content = (tkData && tkData.content) || {};
        const accObj = {
          success: true,
          channelId: cid,
          chatChannelId: chatCid,
          accessToken: content.accessToken,
          extraToken: content.extraToken || ''
        };
        if (accObj.accessToken) chatAccessCache[cid] = { ts: Date.now(), data: accObj };
        return jsonResp(accObj);
      } catch (e) {
        return jsonResp({ success: false, error: '채팅 토큰 발급 실패' });
      }
    }

    if (path.startsWith('/api/chat/') && path.endsWith('/emoji-packs')) {
      const cid = path.split('/')[3];
      const cachedEm = emojiPackCache[cid];
      if (cachedEm && (Date.now() - cachedEm.ts) < 300000) {
        return jsonResp(cachedEm.data);
      }
      try {
        const data = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${cid}/emoji-packs`);
        const c = (data && data.content) || {};
        const emojiMap = {};
        for (const key of ['emojiPacks', 'subscriptionEmojiPacks', 'officialEmojiPacks']) {
          for (const p of (c[key] || [])) {
            for (const em of (p.emojis || [])) {
              if (em.emojiId && em.imageUrl) emojiMap[em.emojiId] = em.imageUrl;
            }
          }
        }
        const emObj = { success: true, emojis: emojiMap };
        emojiPackCache[cid] = { ts: Date.now(), data: emObj };
        return jsonResp(emObj);
      } catch (e) {
        return jsonResp({ success: true, emojis: {} });
      }
    }

    // 6. Chzzk Bookmarks (LocalStorage Personal)
    const normalizeBookmark = (b) => {
      const cid = b.channelId || b.channel_id || '';
      const cname = sanitizeText(b.channelName || b.channel_name || cid);
      const cimg = b.channelImageUrl || b.channel_image_url || './static/img/favicon.png';
      return {
        channelId: cid,
        channelName: cname,
        channelImageUrl: cimg,
        notify: b.notify !== undefined ? Boolean(b.notify) : (b.notify_enabled !== undefined ? Boolean(b.notify_enabled) : true),
        addedAt: b.addedAt || b.added_at || new Date().toISOString()
      };
    };

    if (path === '/api/bookmarks') {
      if (method === 'GET') {
        let bms = lsGet('bookmarks', []).map(normalizeBookmark).filter(b => b.channelId);
        const livesMap = {};
        for (const l of cachedLivesList) livesMap[l.channelId] = l;

        // Check live status & missing avatars for bookmarked channels not in top cached lives
        const missingLiveCids = bms
          .filter(b => !livesMap[b.channelId])
          .map(b => b.channelId)
          .slice(0, 15);
        const fetchedDetails = {};
        if (missingLiveCids.length > 0) {
          await Promise.all(missingLiveCids.map(async (cid) => {
            try {
              const det = await fetchLiveDetailCached(cid);
              if (det && det.success && det.isOnline) {
                fetchedDetails[cid] = det;
              }
            } catch (_) {}
          }));
        }

        // Backfill missing channelImageUrl for offline bookmarks
        let changed = false;
        await Promise.all(bms.map(async (b) => {
          if (!b.channelImageUrl || b.channelImageUrl.endsWith('/favicon.png')) {
            const liveHit = livesMap[b.channelId] || fetchedDetails[b.channelId];
            if (liveHit && liveHit.channelImageUrl) {
              b.channelImageUrl = liveHit.channelImageUrl;
              if (liveHit.channelName) b.channelName = liveHit.channelName;
              changed = true;
            } else {
              try {
                const cRes = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${b.channelId}`);
                const cInfo = cRes && cRes.content;
                if (cInfo && cInfo.channelImageUrl) {
                  b.channelImageUrl = cInfo.channelImageUrl;
                  if (cInfo.channelName) b.channelName = sanitizeText(cInfo.channelName);
                  changed = true;
                }
              } catch (_) {}
            }
          }
        }));
        if (changed) lsSet('bookmarks', bms);

        const enriched = bms.map(b => {
          const live = livesMap[b.channelId] || fetchedDetails[b.channelId];
          const cImg = (live && live.channelImageUrl) || b.channelImageUrl || './static/img/favicon.png';
          const cName = (live && live.channelName) || b.channelName;
          const liveTitle = live ? (live.liveTitle || live.title || '') : '';
          return {
            ...b,
            channelId: b.channelId,
            channelName: cName,
            channelImageUrl: cImg,
            isOnline: Boolean(live),
            liveTitle: liveTitle,
            title: liveTitle,
            categoryValue: live ? (live.categoryValue || '기타') : '',
            userCount: live ? (live.userCount || 0) : 0,
            thumbUrl: live ? (live.thumbUrl || cImg) : '',
            notify: b.notify !== false
          };
        });
        enriched.sort((a, b) => (a.isOnline === b.isOnline ? (b.userCount || 0) - (a.userCount || 0) : (a.isOnline ? -1 : 1)));
        return jsonResp({ bookmarks: enriched });
      } else if (method === 'POST') {
        const bms = lsGet('bookmarks', []).map(normalizeBookmark).filter(b => b.channelId);
        const rawInput = String(bodyObj.channel_id || bodyObj.channelId || '').trim();
        if (!rawInput) {
          return jsonResp({ success: false, error: '채널 ID, 링크 또는 스트리머명을 입력해주세요.' });
        }

        const urlMatch = rawInput.match(/chzzk\.naver\.com\/(?:live\/)?([a-f0-9]{32})/i);
        const cleanId = urlMatch ? urlMatch[1].toLowerCase() : rawInput;
        let targetId = '';
        let targetName = sanitizeText(bodyObj.channel_name || bodyObj.channelName || '');
        let targetImg = bodyObj.channel_image_url || bodyObj.channelImageUrl || '';

        if (/^[a-f0-9]{32}$/i.test(cleanId)) {
          targetId = cleanId.toLowerCase();
          if (!targetName || !targetImg) {
            try {
              const cData = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/channels/${targetId}`);
              const cInfo = (cData && cData.content) || {};
              targetName = targetName || sanitizeText(cInfo.channelName || '');
              targetImg = targetImg || cInfo.channelImageUrl || '';
            } catch (_) {}
          }
        } else {
          try {
            const sData = await proxyFetchJson(`https://api.chzzk.naver.com/service/v1/search/channels?keyword=${encodeURIComponent(rawInput)}&size=5`);
            const rawList = (sData && sData.content && sData.content.data) || [];
            if (rawList.length > 0 && rawList[0].channel) {
              const ch = rawList[0].channel;
              targetId = ch.channelId || '';
              targetName = targetName || sanitizeText(ch.channelName || rawInput);
              targetImg = targetImg || ch.channelImageUrl || '';
            }
          } catch (_) {}
        }

        if (!targetId || !/^[a-f0-9]{32}$/i.test(targetId)) {
          return jsonResp({ success: false, error: `'${sanitizeText(rawInput)}' 스트리머 또는 채널을 찾을 수 없습니다.` });
        }

        const existing = bms.find(b => b.channelId === targetId);
        const newBm = {
          channelId: targetId,
          channelName: targetName || (existing && existing.channelName) || targetId,
          channelImageUrl: targetImg || (existing && existing.channelImageUrl) || './static/img/favicon.png',
          notify: existing ? existing.notify : true,
          addedAt: (existing && existing.addedAt) || new Date().toISOString()
        };
        const nextList = [newBm, ...bms.filter(b => b.channelId !== targetId)];
        lsSet('bookmarks', nextList);
        return jsonResp({ success: true, bookmark: newBm, bookmarks: nextList });
      }
    }
    if (path.startsWith('/api/bookmarks/')) {
      const parts = path.split('/');
      const cid = decodeURIComponent(parts[3] || '');
      if (method === 'DELETE') {
        let bms = lsGet('bookmarks', []).map(normalizeBookmark).filter(b => b.channelId && b.channelId !== cid);
        lsSet('bookmarks', bms);
        return jsonResp({ success: true });
      }
      if (path.endsWith('/notify')) {
        const bms = lsGet('bookmarks', []).map(normalizeBookmark).filter(b => b.channelId);
        let newNotify = true;
        const target = bms.find(b => b.channelId === cid);
        if (target) {
          target.notify = !(target.notify !== false);
          newNotify = target.notify;
          lsSet('bookmarks', bms);
        }
        return jsonResp({ success: true, notify: newNotify });
      }
      return jsonResp({ success: true, notify: true });
    }

    // 7. YouTube Data (한국어 기본화 oEmbed + Piped/Invidious 듀얼 + 댓글/답글/설명 완벽 보정)
    if (path === '/api/youtube/shorts') {
      const reqKw = (urlObj.searchParams.get('keyword') || '').trim();
      const reqChannelId = cleanYtId(urlObj.searchParams.get('channelId') || '');
      const pageNum = Math.max(0, parseInt(urlObj.searchParams.get('page') || '0', 10) || 0);
      const kws = lsGet('yt_keywords', ['치지직', '스텔라이브', '게임']);
      const hist = lsGet('yt_history', []);
      const bms = lsGet('yt_bookmarks', []);

      let shorts = [];
      if (reqChannelId) {
        const chData = await invidiousFetchJson(`/api/v1/channels/${reqChannelId}/shorts?hl=ko`);
        const chRaw = (chData && Array.isArray(chData.videos)) ? chData.videos : (Array.isArray(chData) ? chData : []);
        shorts = chRaw.map(mapInvidiousVideo).filter(v => v.videoId && (!v.lengthSeconds || v.lengthSeconds <= 90));
        if (shorts.length === 0) {
          const pCh = await pipedFetchJson(`/channel/${reqChannelId}`);
          if (pCh && Array.isArray(pCh.relatedStreams)) {
            shorts = pCh.relatedStreams.map(mapPipedVideo).filter(v => v.videoId && v.lengthSeconds > 0 && v.lengthSeconds <= 68);
          }
        }
      } else {
        const pool = [];
        if (reqKw) {
          pool.push(reqKw);
        } else {
          kws.forEach(k => { if (k) pool.push(k); });
          hist.slice(0, 4).forEach(h => {
            if (h && h.channelName && !pool.includes(h.channelName)) pool.push(h.channelName);
          });
          bms.slice(0, 3).forEach(b => {
            if (b && b.channelName && !pool.includes(b.channelName)) pool.push(b.channelName);
          });
          if (pool.length === 0) pool.push('치지직', '게임');
        }
        const seedKw = pool[pageNum % pool.length] || '치지직';
        const invPage = Math.floor(pageNum / pool.length) + 1;
        const searchQ = seedKw.includes('shorts') ? seedKw : `${seedKw} shorts`;
        const rawInv = await invidiousFetchJson(`/api/v1/search?q=${encodeURIComponent(searchQ)}&duration=short&type=video&region=KR&hl=ko&page=${invPage}`);
        if (Array.isArray(rawInv) && rawInv.length > 0) {
          shorts = rawInv
            .filter(x => x.type === 'video' || x.videoId)
            .map(mapInvidiousVideo)
            .filter(v => v.videoId && v.lengthSeconds > 0 && v.lengthSeconds <= 68);
        }
        if (shorts.length === 0) {
          const rawPiped = await pipedFetchJson(`/search?q=${encodeURIComponent(seedKw + ' #shorts')}&filter=videos&region=KR`);
          if (rawPiped && Array.isArray(rawPiped.items)) {
            shorts = rawPiped.items
              .filter(x => x.url)
              .map(mapPipedVideo)
              .filter(v => v.videoId && v.lengthSeconds > 0 && v.lengthSeconds <= 68);
          }
        }
      }

      const uniqueShorts = [];
      const seenVid = new Set();
      for (const s of shorts) {
        if (!s.videoId || seenVid.has(s.videoId)) continue;
        seenVid.add(s.videoId);
        uniqueShorts.push(s);
      }

      // 쇼츠 초기 로딩 속도 대폭 개선: 상위 4개만 짧은 타임아웃으로 한국어화, 나머지는 논블로킹/패스트패스
      if (reqChannelId) {
        const chMeta = await fetchYoutubeChannelMetaCached(reqChannelId);
        uniqueShorts.forEach(s => {
          s.channelId = s.channelId || reqChannelId;
          s.channelName = s.channelName || chMeta.channelName || 'YouTube';
          s.channelThumbnail = s.channelThumbnail || chMeta.avatar || '';
          s.channelImageUrl = s.channelImageUrl || chMeta.avatar || '';
        });
        await localizeVideosWithOEmbed(uniqueShorts, 4, 1300);
      } else {
        const uniqueCids = [];
        for (const s of uniqueShorts) {
          if (s.channelId && !s.channelThumbnail && !uniqueCids.includes(s.channelId)) {
            uniqueCids.push(s.channelId);
            if (uniqueCids.length >= 6) break;
          }
        }
        await Promise.all([
          localizeVideosWithOEmbed(uniqueShorts, 4, 1300),
          Promise.race([
            Promise.all(uniqueCids.map(cid => fetchYoutubeChannelMetaCached(cid))),
            new Promise(r => setTimeout(r, 1500))
          ])
        ]);
        uniqueShorts.forEach(s => {
          if (s.channelId && !s.channelThumbnail && ytChannelMetaCache[s.channelId]) {
            s.channelThumbnail = ytChannelMetaCache[s.channelId].avatar || '';
            s.channelImageUrl = s.channelThumbnail;
          }
        });
      }
      return jsonResp({
        success: true,
        shorts: uniqueShorts,
        nextPage: pageNum + 1
      });
    }

    if (path === '/api/youtube/recommendations') {
      const kws = lsGet('yt_keywords', ['치지직', '스텔라이브', '게임']);
      const q = kws[Math.floor(Math.random() * kws.length)] || '치지직';
      let videos = [];
      const rawInv = await invidiousFetchJson(`/api/v1/search?q=${encodeURIComponent(q)}&type=video&region=KR&hl=ko`);
      if (Array.isArray(rawInv) && rawInv.length > 0) {
        videos = rawInv.filter(x => x.type === 'video' || x.videoId).map(mapInvidiousVideo);
      } else {
        const rawPiped = await pipedFetchJson(`/search?q=${encodeURIComponent(q)}&filter=videos&region=KR`);
        if (rawPiped && Array.isArray(rawPiped.items)) {
          videos = rawPiped.items.filter(x => x.url).map(mapPipedVideo);
        } else {
          const trend = await pipedFetchJson('/trending?region=KR') || await invidiousFetchJson('/api/v1/trending?region=KR&hl=ko');
          if (Array.isArray(trend)) {
            videos = trend.map(x => x.videoId ? mapInvidiousVideo(x) : mapPipedVideo(x));
          }
        }
      }
      await localizeVideosWithOEmbed(videos, 24);
      return jsonResp({ success: true, videos });
    }
    if (path === '/api/youtube/search') {
      const q = urlObj.searchParams.get('query') || urlObj.searchParams.get('q') || '';
      let raw = await invidiousFetchJson(`/api/v1/search?q=${encodeURIComponent(q)}&region=KR&hl=ko`);
      let videos = [];
      let channels = [];
      if (Array.isArray(raw) && raw.length > 0) {
        videos = raw.filter(x => x.type === 'video' || x.videoId).map(mapInvidiousVideo);
        channels = raw.filter(x => x.type === 'channel').map(c => {
          const cid = cleanYtId(c.authorId);
          const cname = sanitizeText(c.author);
          const subStr = c.subCount ? `${Number(c.subCount).toLocaleString()}명` : '';
          const thumb = resolveAvatarUrl(c, true);
          if (cid && thumb && !thumb.includes('favicon.png')) {
            ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: cname, avatar: thumb, subscriberCount: subStr };
          }
          return { channelId: cid, channelName: cname, thumbnail: thumb, subscriberCount: subStr };
        });
      } else {
        const pData = await pipedFetchJson(`/search?q=${encodeURIComponent(q)}&filter=all&region=KR`);
        const pItems = (pData && Array.isArray(pData.items)) ? pData.items : [];
        videos = pItems.filter(x => x.type === 'stream' || (x.url && x.url.includes('watch?v='))).map(mapPipedVideo);
        channels = pItems.filter(x => x.type === 'channel').map(c => {
          const cid = cleanYtId((c.url || '').split('/').pop());
          const cname = sanitizeText(c.name || '');
          const subStr = (c.subscribers >= 0) ? `${Number(c.subscribers).toLocaleString()}명` : '';
          const thumb = resolveAvatarUrl(c, true);
          if (cid && thumb && !thumb.includes('favicon.png')) {
            ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: cname, avatar: thumb, subscriberCount: subStr };
          }
          return { channelId: cid, channelName: cname, thumbnail: thumb, subscriberCount: subStr };
        });
      }
      videos.forEach(v => {
        if (v.channelId && !v.channelThumbnail && ytChannelMetaCache[v.channelId]) {
          v.channelThumbnail = ytChannelMetaCache[v.channelId].avatar || '';
          v.channelImageUrl = v.channelThumbnail;
        }
      });
      await localizeVideosWithOEmbed(videos, 24);
      return jsonResp({ success: true, query: q, videos, channels, total: videos.length });
    }
    if (path.startsWith('/api/youtube/related/')) {
      const vid = cleanYtId(path.split('/').pop());
      let related = [];
      const data = await invidiousFetchJson(`/api/v1/videos/${vid}?hl=ko`);
      if (data && Array.isArray(data.recommendedVideos) && data.recommendedVideos.length > 0) {
        related = data.recommendedVideos.map(mapInvidiousVideo);
      } else {
        const kws = lsGet('yt_keywords', ['치지직', '게임']);
        const fallbackRaw = await invidiousFetchJson(`/api/v1/search?q=${encodeURIComponent(kws[0] || '치지직')}&type=video&region=KR&hl=ko`) || await pipedFetchJson('/trending?region=KR');
        if (Array.isArray(fallbackRaw)) {
          related = fallbackRaw
            .map(x => x.videoId ? mapInvidiousVideo(x) : mapPipedVideo(x))
            .filter(v => v.videoId && v.videoId !== vid);
        }
      }
      await localizeVideosWithOEmbed(related, 20);
      return jsonResp({ success: true, videos: related });
    }
    if (path.startsWith('/api/youtube/comments/replies')) {
      const token = urlObj.searchParams.get('continuation') || urlObj.searchParams.get('token') || '';
      let vid = cleanYtId(urlObj.searchParams.get('video_id') || '');
      if (!vid && token && commentTokenVideoMap[token]) {
        vid = cleanYtId(commentTokenVideoMap[token]);
      }
      if (!token || !vid) return jsonResp({ success: false, replies: [] });

      let replies = [];
      let nextToken = null;
      const data = await invidiousFetchJson(`/api/v1/comments/${vid}?continuation=${encodeURIComponent(token)}&hl=ko`);
      if (data && Array.isArray(data.comments) && data.comments.length > 0) {
        replies = data.comments.map(c => ({
          id: c.commentId,
          author: sanitizeText(c.author || '익명'),
          avatar: resolveAvatarUrl(c),
          published: formatKoreanRelativeTime(c.publishedText || ''),
          content: sanitizeText(c.content || c.contentHtml || ''),
          likeCount: c.likeCount > 0 ? String(c.likeCount) : ''
        }));
        nextToken = data.continuation || null;
      } else {
        const pRep = await pipedFetchJson(`/nextpage/comments/${vid}?nextpage=${encodeURIComponent(token)}`);
        if (pRep && Array.isArray(pRep.comments)) {
          replies = pRep.comments.map(c => ({
            id: c.commentId,
            author: sanitizeText(c.author || '익명'),
            avatar: resolveAvatarUrl(c),
            published: formatKoreanRelativeTime(c.commentedTime || ''),
            content: sanitizeText(c.commentText || ''),
            likeCount: c.likeCount > 0 ? String(c.likeCount) : ''
          }));
          nextToken = pRep.nextpage || null;
        }
      }
      if (nextToken) commentTokenVideoMap[nextToken] = vid;
      return jsonResp({ success: true, replies, nextToken, continuationToken: nextToken });
    }
    if (path.startsWith('/api/youtube/comments/')) {
      const vid = cleanYtId(path.split('/').pop());
      const cont = urlObj.searchParams.get('continuation') || '';
      const ep = `/api/v1/comments/${vid}?hl=ko` + (cont ? `&continuation=${encodeURIComponent(cont)}` : '');
      const [cData, vData, oemData] = await Promise.all([
        invidiousFetchJson(ep),
        cont ? Promise.resolve(null) : invidiousFetchJson(`/api/v1/videos/${vid}?hl=ko`),
        cont ? Promise.resolve(null) : fetchYoutubeOembed(vid)
      ]);

      let comments = [];
      let nextCont = null;
      if (cData && Array.isArray(cData.comments) && cData.comments.length > 0) {
        comments = cData.comments.map(c => {
          const rTok = c.replies ? (c.replies.continuation || '') : '';
          if (rTok) commentTokenVideoMap[rTok] = vid;
          return {
            id: c.commentId,
            author: sanitizeText(c.author || '익명'),
            avatar: resolveAvatarUrl(c),
            published: formatKoreanRelativeTime(c.publishedText || ''),
            content: sanitizeText(c.content || c.contentHtml || ''),
            likeCount: c.likeCount > 0 ? String(c.likeCount) : '',
            replyToken: rTok,
            replyCount: c.replies ? (c.replies.replyCount || 0) : 0,
            replyLabel: c.replies && c.replies.replyCount ? `답글 ${c.replies.replyCount}개` : '답글'
          };
        });
        nextCont = cData.continuation || null;
      } else {
        // Fallback to Piped comments when Invidious returns 404/empty
        const pEp = cont
          ? `/nextpage/comments/${vid}?nextpage=${encodeURIComponent(cont)}`
          : `/comments/${vid}`;
        const pData = await pipedFetchJson(pEp);
        if (pData && Array.isArray(pData.comments)) {
          comments = pData.comments.map(c => {
            const rTok = c.repliesPage || '';
            if (rTok) commentTokenVideoMap[rTok] = vid;
            return {
              id: c.commentId,
              author: sanitizeText(c.author || '익명'),
              avatar: resolveAvatarUrl(c),
              published: formatKoreanRelativeTime(c.commentedTime || ''),
              content: sanitizeText(c.commentText || ''),
              likeCount: c.likeCount > 0 ? String(c.likeCount) : '',
              replyToken: rTok,
              replyCount: c.replyCount || 0,
              replyLabel: c.replyCount ? `답글 ${c.replyCount}개` : '답글'
            };
          });
          nextCont = pData.nextpage || null;
        }
      }
      if (nextCont) commentTokenVideoMap[nextCont] = vid;

      const videoInfo = vData ? {
        title: sanitizeText((oemData && oemData.title) || vData.title || ''),
        description: sanitizeText(vData.description || ''),
        viewCount: vData.viewCount ? `조회수 ${Number(vData.viewCount).toLocaleString()}회` : '',
        dateText: formatKoreanRelativeTime(vData.publishedText || '')
      } : {};
      return jsonResp({
        success: true,
        comments,
        continuationToken: nextCont,
        hasMore: Boolean(nextCont),
        videoInfo
      });
    }
    if (path.startsWith('/api/youtube/channel/')) {
      const cid = cleanYtId(path.split('/').pop());
      const metaOnly = urlObj.searchParams.get('metaOnly') === '1';
      if (metaOnly) {
        const chMeta = await fetchYoutubeChannelMetaCached(cid);
        return jsonResp({
          success: true,
          channelId: cid,
          channelName: chMeta.channelName,
          avatar: chMeta.avatar || './static/img/favicon.png',
          subscriberCount: chMeta.subscriberCount
        });
      }
      const [chMeta, data] = await Promise.all([
        fetchYoutubeChannelMetaCached(cid),
        invidiousFetchJson(`/api/v1/channels/${cid}/videos?hl=ko`)
      ]);
      let videos = (data && Array.isArray(data.videos)) ? data.videos.map(mapInvidiousVideo) : [];
      let avatar = chMeta.avatar || '';
      let chName = chMeta.channelName || '';
      let subCount = chMeta.subscriberCount || '';

      if (videos.length === 0 || !avatar) {
        const pCh = await pipedFetchJson(`/channel/${cid}`);
        if (pCh) {
          if (!avatar && pCh.avatarUrl) avatar = normalizeYtThumbUrl(pCh.avatarUrl);
          if (!chName && pCh.name) chName = sanitizeText(pCh.name);
          if (!subCount && pCh.subscriberCount >= 0) subCount = `${Number(pCh.subscriberCount).toLocaleString()}명`;
          if (videos.length === 0 && Array.isArray(pCh.relatedStreams)) {
            videos = pCh.relatedStreams.map(mapPipedVideo);
          }
          if (cid && (avatar || chName)) {
            ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: chName, avatar, subscriberCount: subCount };
          }
        }
      }
      videos.forEach(v => {
        if (!v.channelThumbnail && avatar) {
          v.channelThumbnail = avatar;
          v.channelImageUrl = avatar;
        }
      });
      await localizeVideosWithOEmbed(videos, 24);
      return jsonResp({
        success: true,
        channelId: cid,
        channelName: chName,
        avatar: avatar || './static/img/favicon.png',
        subscriberCount: subCount,
        videos
      });
    }
    if (path.startsWith('/api/youtube/subtitles/')) {
      return jsonResp({ success: false, cues: [] });
    }
    if (path.startsWith('/api/youtube/live_chat/')) {
      const vid = cleanYtId(path.split('/').pop());
      const hostName = (window.location && window.location.hostname && window.location.hostname !== 'null')
        ? window.location.hostname
        : 'boodlei.github.io';
      const embedUrl = hostName
        ? `https://www.youtube.com/live_chat?v=${encodeURIComponent(vid)}&embed_domain=${encodeURIComponent(hostName)}&dark_theme=1`
        : '';
      return jsonResp({
        success: true,
        videoId: vid,
        useEmbedIframe: Boolean(embedUrl),
        embedUrl,
        messages: []
      });
    }
    if (path.startsWith('/api/youtube/playlist/')) {
      const plId = cleanYtId(path.split('/').pop());
      let plTitle = 'YouTube 재생목록';
      let videos = [];
      const invPl = await invidiousFetchJson(`/api/v1/playlists/${encodeURIComponent(plId)}?hl=ko`);
      if (invPl && Array.isArray(invPl.videos) && invPl.videos.length > 0) {
        plTitle = sanitizeText(invPl.title || plTitle);
        videos = invPl.videos.map(mapInvidiousVideo).filter(x => x.videoId);
      } else {
        const pPl = await pipedFetchJson(`/playlists/${encodeURIComponent(plId)}`);
        if (pPl && Array.isArray(pPl.relatedStreams) && pPl.relatedStreams.length > 0) {
          plTitle = sanitizeText(pPl.name || pPl.title || plTitle);
          videos = pPl.relatedStreams.map(mapPipedVideo).filter(x => x.videoId);
        }
      }
      return jsonResp({ success: videos.length > 0, playlistId: plId, title: plTitle, videos });
    }

    // YouTube Local Storage CRUD (camelCase + snake_case 통합 정규화)
    const normalizeYtChannelBm = (x) => {
      const cid = cleanYtId(x.channelId || x.channel_id || '');
      let thumb = normalizeYtThumbUrl(x.thumbnail || '');
      if (!thumb && cid && ytChannelMetaCache[cid] && ytChannelMetaCache[cid].avatar) {
        thumb = ytChannelMetaCache[cid].avatar;
      }
      return {
        channelId: cid,
        channelName: sanitizeText(x.channelName || x.channel_name || x.channelId || x.channel_id || 'YouTube'),
        thumbnail: thumb || './static/img/favicon.png',
        subscriberCount: sanitizeText(x.subscriberCount || x.subscriber_count || ''),
        addedAt: x.addedAt || x.added_at || new Date().toISOString()
      };
    };

    const normalizeYtVideoItem = (x) => {
      const vid = cleanYtId(x.videoId || x.video_id || x.id || '');
      return {
        videoId: vid,
        id: vid,
        title: sanitizeText(x.title || '유튜브 영상'),
        channelName: sanitizeText(x.channelName || x.channel_name || 'YouTube'),
        channelId: cleanYtId(x.channelId || x.channel_id || ''),
        thumbnail: x.thumbnail || (vid ? `https://i.ytimg.com/vi/${vid}/hqdefault.jpg` : './static/img/favicon.png'),
        duration: x.duration || '',
        addedAt: x.addedAt || x.added_at || x.bookmarkedAt || new Date().toISOString(),
        watchedAt: x.watchedAt || x.watched_at || '',
        watchCount: x.watchCount || 1
      };
    };

    const normalizePlaylist = (p) => ({
      id: p.id || ('pl_' + Date.now()),
      title: sanitizeText(p.title || p.name || '새 재생목록'),
      description: sanitizeText(p.description || ''),
      type: p.type || 'custom',
      createdAt: p.createdAt || new Date().toISOString(),
      videos: Array.isArray(p.videos) ? p.videos.map(normalizeYtVideoItem) : (Array.isArray(p.items) ? p.items.map(normalizeYtVideoItem) : [])
    });

    if (path.startsWith('/api/youtube/bookmarks')) {
      if (method === 'GET') {
        const rawList = lsGet('yt_bookmarks', []).map(normalizeYtChannelBm).filter(x => x.channelId);
        // 저장된 즐겨찾기 중 프로필 이미지가 비어있는 채널은 백그라운드 또는 캐시로 보완
        const missing = rawList.filter(x => !x.thumbnail || x.thumbnail.includes('favicon.png')).slice(0, 4);
        if (missing.length > 0) {
          await Promise.race([
            Promise.all(missing.map(async (b) => {
              const m = await fetchYoutubeChannelMetaCached(b.channelId);
              if (m && m.avatar) b.thumbnail = m.avatar;
            })),
            new Promise(r => setTimeout(r, 1500))
          ]);
          lsSet('yt_bookmarks', rawList);
        }
        return jsonResp({ success: true, bookmarks: rawList });
      }
      if (method === 'POST') {
        const list = lsGet('yt_bookmarks', []).map(normalizeYtChannelBm).filter(x => x.channelId);
        const item = normalizeYtChannelBm(bodyObj);
        if (item.channelId && (!item.thumbnail || item.thumbnail.includes('favicon.png'))) {
          const m = await fetchYoutubeChannelMetaCached(item.channelId);
          if (m && m.avatar) item.thumbnail = m.avatar;
          if (!item.subscriberCount && m && m.subscriberCount) item.subscriberCount = m.subscriberCount;
        }
        if (item.channelId && !list.some(x => x.channelId === item.channelId)) {
          list.unshift(item);
          lsSet('yt_bookmarks', list);
        }
        return jsonResp({ success: true, bookmark: item, bookmarks: list });
      }
      if (method === 'DELETE') {
        const cid = decodeURIComponent(path.split('/').pop() || '');
        const list = lsGet('yt_bookmarks', []).map(normalizeYtChannelBm).filter(x => x.channelId && x.channelId !== cid);
        lsSet('yt_bookmarks', list);
        return jsonResp({ success: true, channelId: cid });
      }
    }
    if (path.startsWith('/api/youtube/video_bookmarks')) {
      if (method === 'GET') {
        const list = lsGet('yt_video_bookmarks', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        return jsonResp({ success: true, bookmarks: list });
      }
      if (method === 'POST') {
        const list = lsGet('yt_video_bookmarks', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        const item = normalizeYtVideoItem(bodyObj);
        if (item.videoId && !list.some(x => x.videoId === item.videoId)) {
          list.unshift(item);
          lsSet('yt_video_bookmarks', list);
        }
        return jsonResp({ success: true, bookmark: item, bookmarks: list });
      }
      if (method === 'DELETE') {
        const vid = decodeURIComponent(path.split('/').pop() || '');
        const list = lsGet('yt_video_bookmarks', []).map(normalizeYtVideoItem).filter(x => x.videoId && x.videoId !== vid);
        lsSet('yt_video_bookmarks', list);
        return jsonResp({ success: true, videoId: vid });
      }
    }
    if (path.startsWith('/api/youtube/watch_later')) {
      if (path.endsWith('/clear')) {
        lsSet('yt_watch_later', []);
        return jsonResp({ success: true, watchLater: [] });
      }
      if (method === 'GET') {
        const list = lsGet('yt_watch_later', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        return jsonResp({ success: true, watchLater: list });
      }
      if (method === 'POST') {
        let list = lsGet('yt_watch_later', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        const item = normalizeYtVideoItem(bodyObj);
        if (item.videoId) {
          list = [item, ...list.filter(x => x.videoId !== item.videoId)];
          lsSet('yt_watch_later', list);
        }
        return jsonResp({ success: true, entry: item, watchLater: list });
      }
      if (method === 'DELETE') {
        const vid = decodeURIComponent(path.split('/').pop() || '');
        const list = lsGet('yt_watch_later', []).map(normalizeYtVideoItem).filter(x => x.videoId && x.videoId !== vid);
        lsSet('yt_watch_later', list);
        return jsonResp({ success: true, videoId: vid });
      }
    }
    if (path.startsWith('/api/youtube/custom_playlists')) {
      const defaultPls = [{ id: 'pl_default', title: '내가 좋아하는 영상', description: '', type: 'custom', videos: [] }];
      const getPls = () => lsGet('yt_playlists', defaultPls).map(normalizePlaylist);

      if (method === 'GET') {
        return jsonResp({ success: true, playlists: getPls() });
      }
      if (path === '/api/youtube/custom_playlists/import' && method === 'POST') {
        const rawUrl = String(bodyObj.url || '').trim();
        const m = rawUrl.match(/[?&]list=([a-zA-Z0-9_-]+)/);
        const plId = m ? m[1] : rawUrl;
        if (!plId) return jsonResp({ success: false, error: '유효한 재생목록 링크가 아닙니다.' }, 400);

        let plTitle = '가져온 유튜브 재생목록';
        let plAuthor = '';
        let plVideos = [];
        const invPl = await invidiousFetchJson(`/api/v1/playlists/${encodeURIComponent(plId)}?hl=ko`);
        if (invPl && Array.isArray(invPl.videos) && invPl.videos.length > 0) {
          plTitle = sanitizeText(invPl.title || plTitle);
          plAuthor = sanitizeText(invPl.author || '');
          plVideos = invPl.videos.map(mapInvidiousVideo).map(normalizeYtVideoItem);
        } else {
          const pPl = await pipedFetchJson(`/playlists/${encodeURIComponent(plId)}`);
          if (pPl && Array.isArray(pPl.relatedStreams) && pPl.relatedStreams.length > 0) {
            plTitle = sanitizeText(pPl.name || plTitle);
            plAuthor = sanitizeText(pPl.uploader || '');
            plVideos = pPl.relatedStreams.map(mapPipedVideo).map(normalizeYtVideoItem);
          }
        }
        if (plVideos.length === 0) {
          return jsonResp({ success: false, error: '유튜브 재생목록 영상을 가져오지 못했습니다.' }, 400);
        }
        const newPl = {
          id: `yt_${plId}`,
          youtubePlaylistId: plId,
          title: plTitle,
          description: plAuthor ? `유튜브에서 가져옴 (${plAuthor})` : '유튜브에서 가져온 재생목록',
          type: 'imported',
          createdAt: new Date().toISOString(),
          videos: plVideos
        };
        const list = [newPl, ...getPls().filter(p => p.id !== newPl.id)];
        lsSet('yt_playlists', list);
        return jsonResp({ success: true, playlist: newPl, importedCount: plVideos.length, playlists: list });
      }
      if (method === 'POST') {
        const list = getPls();
        const parts = path.split('/');
        const pid = parts[4] ? decodeURIComponent(parts[4]) : '';
        let targetPl = null;
        if (pid && parts[5] === 'videos') {
          const item = normalizeYtVideoItem(bodyObj);
          const pl = list.find(p => p.id === pid);
          if (pl && item.videoId) {
            pl.videos = pl.videos || [];
            if (!pl.videos.some(v => v.videoId === item.videoId)) {
              pl.videos.push(item);
            }
            targetPl = pl;
          }
        } else {
          const title = sanitizeText(bodyObj.title || bodyObj.name || '새 재생목록');
          const desc = sanitizeText(bodyObj.description || '');
          targetPl = { id: 'pl_' + Date.now(), title, description: desc, type: 'custom', createdAt: new Date().toISOString(), videos: [] };
          list.unshift(targetPl);
        }
        lsSet('yt_playlists', list);
        return jsonResp({ success: true, playlist: targetPl, playlists: list });
      }
      if (method === 'DELETE') {
        const parts = path.split('/');
        const pid = decodeURIComponent(parts[4] || '');
        let list = getPls();
        let targetPl = null;
        if (parts.length > 6 && parts[5] === 'videos') {
          const vid = decodeURIComponent(parts[6] || '');
          const pl = list.find(p => p.id === pid);
          if (pl && Array.isArray(pl.videos)) {
            pl.videos = pl.videos.filter(i => i.videoId !== vid);
            targetPl = pl;
          }
        } else {
          list = list.filter(p => p.id !== pid);
        }
        lsSet('yt_playlists', list);
        return jsonResp({ success: true, playlist: targetPl, playlists: list });
      }
    }
    if (path.startsWith('/api/youtube/keywords')) {
      if (path.endsWith('/reset')) { lsSet('yt_keywords', ['치지직', '스텔라이브', '게임']); return jsonResp({ success: true, keywords: ['치지직', '스텔라이브', '게임'] }); }
      if (method === 'GET') return jsonResp({ success: true, keywords: lsGet('yt_keywords', ['치지직', '스텔라이브', '게임']) });
      if (method === 'POST') {
        const kws = lsGet('yt_keywords', []);
        if (bodyObj.keyword && !kws.includes(bodyObj.keyword)) kws.push(sanitizeText(bodyObj.keyword));
        lsSet('yt_keywords', kws);
        return jsonResp({ success: true, keywords: kws });
      }
      if (method === 'DELETE') {
        const kw = decodeURIComponent(path.split('/').pop());
        const kws = lsGet('yt_keywords', []).filter(k => k !== kw);
        lsSet('yt_keywords', kws);
        return jsonResp({ success: true, keywords: kws });
      }
    }
    if (path.startsWith('/api/youtube/history')) {
      if (path.endsWith('/clear')) { lsSet('yt_history', []); return jsonResp({ success: true }); }
      if (method === 'GET') {
        const list = lsGet('yt_history', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        return jsonResp({ success: true, history: list });
      }
      if (method === 'POST') {
        const list = lsGet('yt_history', []).map(normalizeYtVideoItem).filter(x => x.videoId);
        const item = normalizeYtVideoItem(bodyObj);
        if (item.videoId) {
          const prev = list.find(x => x.videoId === item.videoId);
          item.watchCount = prev ? ((prev.watchCount || 1) + 1) : 1;
          item.watchedAt = new Date().toLocaleString('ko-KR', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
          const filtered = list.filter(x => x.videoId !== item.videoId);
          filtered.unshift(item);
          lsSet('yt_history', filtered.slice(0, 100));
        }
        return jsonResp({ success: true });
      }
      if (method === 'DELETE') {
        const vid = decodeURIComponent(path.split('/').pop() || '');
        const list = lsGet('yt_history', []).map(normalizeYtVideoItem).filter(x => x.videoId && x.videoId !== vid);
        lsSet('yt_history', list);
        return jsonResp({ success: true, videoId: vid });
      }
    }

    // 8. 녹화 & 캡처 엔진 (Android 네이티브 HLS/fMP4 다운로더 우선 + 웹 브라우저 MediaRecorder 폴백)
    if (path === '/api/recorder/start') {
      const chId = bodyObj.channel_id;
      const chName = bodyObj.channel_name || chId || 'Stream';
      const titleStr = bodyObj.title || `${chName} 실시간 방송`;
      const qualityName = bodyObj.quality_name || 'Original';
      let targetSlot = null;
      if (window.multiview && window.multiview.slots) {
        targetSlot = window.multiview.slots.find(s => s.active && s.channelId === chId);
      }

      // Case A: Android APK Native HLS/fMP4 Segment Recorder
      if (window.AndroidChzzk && typeof window.AndroidChzzk.startNativeRecord === 'function') {
        const hlsUrl = (targetSlot && (targetSlot.hlsUrl || targetSlot.streamUrl)) || bodyObj.stream_url || '';
        if (!hlsUrl) {
          return jsonResp({ success: false, error: '스트림 주소를 확인할 수 없습니다. 방송 재생 중 녹화를 눌러주세요.' });
        }
        try {
          const resStr = window.AndroidChzzk.startNativeRecord(hlsUrl, chName, chId);
          const resObj = JSON.parse(resStr);
          if (resObj && resObj.success) {
            if (resObj.job) {
              if (!resObj.job.title) resObj.job.title = titleStr;
              if (!resObj.job.qualityName) resObj.job.qualityName = qualityName;
            }
            if (typeof window.AndroidChzzk.updateNativeJobMeta === 'function' && resObj.job_id) {
              window.AndroidChzzk.updateNativeJobMeta(resObj.job_id, titleStr, qualityName);
            }
            webRecorderJobs[resObj.job_id] = resObj.job;
            return jsonResp(resObj);
          }
          return jsonResp({
            success: false,
            alreadyRecording: Boolean(resObj && resObj.alreadyRecording),
            job_id: resObj && resObj.job_id,
            job: resObj && resObj.job,
            error: (resObj && resObj.error) || '네이티브 녹화 시작 실패'
          });
        } catch (e) {
          return jsonResp({ success: false, error: '안드로이드 녹화 브릿지 오류: ' + e.message });
        }
      }

      // Case B: Browser Web MediaRecorder (중복 녹화 차단 포함)
      const existingWebJob = Object.values(webRecorderJobs).find(
        j => j.channel_id === chId && (j.status === 'recording' || j.status === 'paused')
      );
      if (existingWebJob) {
        return jsonResp({
          success: false,
          alreadyRecording: true,
          job_id: existingWebJob.job_id,
          job: {
            ...existingWebJob,
            jobId: existingWebJob.job_id,
            channelId: existingWebJob.channel_id,
            channelName: existingWebJob.channel_name,
            duration: existingWebJob.elapsed_seconds || 0,
            fileSize: existingWebJob.file_size || 0
          },
          error: '이미 해당 방송을 녹화 중입니다.'
        });
      }

      const targetVideo = targetSlot ? targetSlot.videoEl : null;
      if (!targetVideo) {
        return jsonResp({ success: false, error: '웹버전에서는 현재 멀티뷰 슬롯에서 재생 중인 방송만 녹화할 수 있습니다.' });
      }

      let stream = null;
      try {
        stream = targetVideo.captureStream ? targetVideo.captureStream() : targetVideo.mozCaptureStream();
      } catch (e) {}
      if (!stream) {
        return jsonResp({ success: false, error: '현재 브라우저(또는 iOS 정책)에서 비디오 스트림 캡처를 지원하지 않습니다.' });
      }

      const jobId = 'webrec_' + Date.now();
      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus') ? 'video/webm;codecs=vp9,opus' : 'video/webm';
      const rec = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      const fname = `TheChzzk_녹화_${chName}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '_')}.webm`;
      const jobObj = {
        job_id: jobId,
        jobId: jobId,
        channel_id: chId,
        channelId: chId,
        channel_name: sanitizeText(chName),
        channelName: sanitizeText(chName),
        title: sanitizeText(titleStr),
        qualityName: qualityName,
        status: 'recording',
        start_time: Date.now() / 1000,
        elapsed_seconds: 0,
        duration: 0,
        file_size: 0,
        fileSize: 0,
        finalPath: '',
        filename: fname,
        recorder: rec,
        chunks: chunks
      };

      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunks.push(ev.data);
          const sz = chunks.reduce((s, c) => s + c.size, 0);
          jobObj.file_size = sz;
          jobObj.fileSize = sz;
        }
      };

      rec.onstop = async () => {
        jobObj.status = 'completed';
        const blob = new Blob(chunks, { type: mimeType });
        const blobUrl = URL.createObjectURL(blob);
        jobObj.finalPath = blobUrl;

        let savedToDir = false;
        if (selectedDirectoryHandle && typeof selectedDirectoryHandle.getFileHandle === 'function') {
          try {
            const fh = await selectedDirectoryHandle.getFileHandle(jobObj.filename, { create: true });
            const writable = await fh.createWritable();
            await writable.write(blob);
            await writable.close();
            savedToDir = true;
          } catch (err) {}
        }

        if (!savedToDir) {
          const a = document.createElement('a');
          a.href = blobUrl;
          a.download = jobObj.filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }

        webCompletedRecordings.unshift({
          name: jobObj.filename,
          path: blobUrl,
          size: blob.size,
          modified: Date.now() / 1000,
          isBlob: true
        });
        if (window.recorderUI) window.recorderUI.loadData();
        if (window.app) window.app.showToast(savedToDir ? `지정 폴더에 저장됨: ${jobObj.filename}` : `녹화 완료! 다운로드되었습니다: ${jobObj.filename}`, 'success');
      };

      rec.start(1000);
      webRecorderJobs[jobId] = jobObj;
      return jsonResp({ success: true, job_id: jobId, job: jobObj });
    }

    if (path === '/api/recorder/jobs') {
      if (window.AndroidChzzk && typeof window.AndroidChzzk.getNativeJobs === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.getNativeJobs()));
        } catch (e) {}
      }
      const now = Date.now() / 1000;
      const list = Object.values(webRecorderJobs).map(j => {
        const dur = j.status === 'recording' ? Math.max(0, Math.floor(now - j.start_time)) : (j.elapsed_seconds || 0);
        return {
          jobId: j.job_id,
          job_id: j.job_id,
          channelId: j.channel_id,
          channel_id: j.channel_id,
          channelName: j.channel_name,
          channel_name: j.channel_name,
          title: j.title || j.channel_name,
          qualityName: j.qualityName || 'Original',
          status: j.status,
          duration: dur,
          elapsed_seconds: dur,
          fileSize: j.file_size || 0,
          file_size: j.file_size || 0,
          finalPath: j.finalPath || '',
          filename: j.filename
        };
      });
      return jsonResp({ jobs: list });
    }

    if (path.startsWith('/api/recorder/pause/')) {
      const jid = path.split('/').pop();
      if (window.AndroidChzzk && typeof window.AndroidChzzk.pauseNativeRecord === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.pauseNativeRecord(jid)));
        } catch (e) {}
      }
      const job = webRecorderJobs[jid];
      if (job && job.recorder && job.recorder.state === 'recording') {
        job.elapsed_seconds = Math.floor(Date.now() / 1000 - job.start_time);
        if (typeof job.recorder.pause === 'function') job.recorder.pause();
        job.status = 'paused';
        return jsonResp({ success: true });
      }
      return jsonResp({ success: false });
    }

    if (path.startsWith('/api/recorder/resume/')) {
      const jid = path.split('/').pop();
      if (window.AndroidChzzk && typeof window.AndroidChzzk.resumeNativeRecord === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.resumeNativeRecord(jid)));
        } catch (e) {}
      }
      const job = webRecorderJobs[jid];
      if (job && job.recorder && job.recorder.state === 'paused') {
        job.start_time = Date.now() / 1000 - (job.elapsed_seconds || 0);
        if (typeof job.recorder.resume === 'function') job.recorder.resume();
        job.status = 'recording';
        return jsonResp({ success: true });
      }
      return jsonResp({ success: false });
    }

    if (path.startsWith('/api/recorder/stop/')) {
      const jid = path.split('/').pop();
      if (window.AndroidChzzk && typeof window.AndroidChzzk.stopNativeRecord === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.stopNativeRecord(jid)));
        } catch (e) {}
      }
      const job = webRecorderJobs[jid];
      if (job && job.recorder && (job.recorder.state === 'recording' || job.recorder.state === 'paused')) {
        if (job.status === 'recording') {
          job.elapsed_seconds = Math.floor(Date.now() / 1000 - job.start_time);
        }
        job.recorder.stop();
        return jsonResp({ success: true });
      }
      return jsonResp({ success: false });
    }

    if (path === '/api/recorder/clear-completed') {
      if (window.AndroidChzzk && typeof window.AndroidChzzk.clearCompletedNativeJobs === 'function') {
        try { window.AndroidChzzk.clearCompletedNativeJobs(); } catch (e) {}
      }
      for (const k of Object.keys(webRecorderJobs)) {
        if (webRecorderJobs[k].status !== 'recording' && webRecorderJobs[k].status !== 'paused') {
          delete webRecorderJobs[k];
        }
      }
      return jsonResp({ success: true });
    }

    if (path.startsWith('/api/recorder/') && method === 'DELETE') {
      const jid = path.split('/').pop();
      if (window.AndroidChzzk && typeof window.AndroidChzzk.deleteNativeJob === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.deleteNativeJob(jid)));
        } catch (e) {}
      }
      delete webRecorderJobs[jid];
      return jsonResp({ success: true });
    }

    if (path === '/api/recordings') {
      if (window.AndroidChzzk && typeof window.AndroidChzzk.listNativeRecordings === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.listNativeRecordings()));
        } catch (e) {}
      }
      return jsonResp({ recordings: webCompletedRecordings });
    }

    if (path === '/api/captures') {
      if (window.AndroidChzzk && typeof window.AndroidChzzk.listNativeCaptures === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.listNativeCaptures()));
        } catch (e) {}
      }
      return jsonResp({ captures: webLocalCaptures });
    }

    if (path === '/api/recordings/save-capture' && method === 'POST') {
      const rawFname = urlObj.searchParams.get('filename') || `capture_${Date.now()}.png`;
      if (!bodyBlob) {
        return jsonResp({ success: false, error: '캡처 이미지 데이터가 비어있습니다.' });
      }
      if (window.AndroidChzzk && typeof window.AndroidChzzk.saveNativeCapture === 'function') {
        try {
          const b64 = await blobToBase64(bodyBlob);
          const resStr = window.AndroidChzzk.saveNativeCapture(rawFname, b64);
          const resObj = JSON.parse(resStr);
          if (window.recorderUI) window.recorderUI.loadCaptures().then(() => window.recorderUI.render());
          return jsonResp(resObj);
        } catch (e) {
          return jsonResp({ success: false, error: '네이티브 캡처 저장 실패: ' + e.message });
        }
      }
      const capBlobUrl = URL.createObjectURL(bodyBlob);
      const cleanName = sanitizeText(rawFname);
      webLocalCaptures.unshift({
        name: cleanName,
        path: capBlobUrl,
        size: bodyBlob.size,
        modified: Date.now() / 1000,
        isBlob: true
      });
      if (window.recorderUI) window.recorderUI.loadCaptures().then(() => window.recorderUI.render());
      return jsonResp({ success: true, filename: cleanName, filePath: capBlobUrl });
    }

    if (path === '/api/recordings/rename' && method === 'POST') {
      const targetPath = bodyObj.file_path || '';
      const newName = bodyObj.new_name || '';
      if (window.AndroidChzzk && typeof window.AndroidChzzk.renameNativeFile === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.renameNativeFile(targetPath, newName)));
        } catch (e) {}
      }
      const item = webCompletedRecordings.find(x => x.path === targetPath) || webLocalCaptures.find(x => x.path === targetPath);
      if (item && newName) {
        item.name = sanitizeText(newName);
        return jsonResp({ success: true, newName: item.name });
      }
      return jsonResp({ success: false, error: '파일명을 변경할 수 없습니다.' });
    }

    if (path === '/api/editor/file' && method === 'DELETE') {
      const targetPath = bodyObj.file_path || '';
      if (window.AndroidChzzk && typeof window.AndroidChzzk.deleteNativeFile === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.deleteNativeFile(targetPath)));
        } catch (e) {}
      }
      let removed = false;
      const rIdx = webCompletedRecordings.findIndex(x => x.path === targetPath);
      if (rIdx !== -1) {
        try { if (targetPath.startsWith('blob:')) URL.revokeObjectURL(targetPath); } catch (e) {}
        webCompletedRecordings.splice(rIdx, 1);
        removed = true;
      }
      const cIdx = webLocalCaptures.findIndex(x => x.path === targetPath);
      if (cIdx !== -1) {
        try { if (targetPath.startsWith('blob:')) URL.revokeObjectURL(targetPath); } catch (e) {}
        webLocalCaptures.splice(cIdx, 1);
        removed = true;
      }
      return jsonResp({ success: removed });
    }

    if (path === '/api/clips/files') {
      if (window.AndroidChzzk && typeof window.AndroidChzzk.listNativeClips === 'function') {
        try {
          return jsonResp(JSON.parse(window.AndroidChzzk.listNativeClips()));
        } catch (e) {}
      }
      return jsonResp({ clips: webCompletedClips });
    }

    if (path === '/api/utils/open-folder') {
      if (window.AndroidChzzk) {
        const info = (typeof window.AndroidChzzk.getStoragePaths === 'function')
          ? window.AndroidChzzk.getStoragePaths()
          : '내부저장소/TheChzzk (recordings / captures)';
        if (window.app) window.app.showToast(`저장 경로: ${info}`, 'info');
      } else if (window.__IS_STATIC_WEB__) {
        pickWebRecordingFolder();
      }
      return jsonResp({ success: true });
    }

    return jsonResp({ success: true, webMode: true });
  }

  // ================= 웹버전 전용: 로컬 녹화 폴더 지정 & 스캔 (PC 클라이언트에 미노출) =================
  async function pickWebRecordingFolder() {
    if (!window.__IS_STATIC_WEB__) return;

    // 1. Chrome/Edge File System Access API
    if (typeof window.showDirectoryPicker === 'function') {
      try {
        const dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        selectedDirectoryHandle = dirHandle;
        await scanDirectoryHandle(dirHandle);
        if (window.app) window.app.showToast(`녹화 폴더('${dirHandle.name}')를 연결하고 영상을 불러왔습니다.`, 'success');
        return;
      } catch (e) {
        if (e.name === 'AbortError') return;
      }
    }

    // 2. Fallback for Safari / Mobile / Unsupported browsers
    let fileInput = document.getElementById('webPolyfillFilePicker');
    if (!fileInput) {
      fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.id = 'webPolyfillFilePicker';
      fileInput.multiple = true;
      fileInput.accept = 'video/*,image/*';
      fileInput.style.display = 'none';
      fileInput.onchange = (ev) => {
        const files = Array.from(ev.target.files || []);
        ingestLocalFiles(files);
      };
      document.body.appendChild(fileInput);
    }
    fileInput.click();
  }

  async function scanDirectoryHandle(dirHandle) {
    const files = [];
    for await (const entry of dirHandle.values()) {
      if (entry.kind === 'file') {
        const f = await entry.getFile();
        files.push(f);
      }
    }
    ingestLocalFiles(files);
  }

  function ingestLocalFiles(files) {
    const videoExts = /\.(mp4|webm|mkv|ts|mov|m4v|avi)$/i;
    const imgExts = /\.(png|jpg|jpeg|webp|gif)$/i;

    let addedVideos = 0;
    let addedImgs = 0;

    files.forEach(f => {
      const blobUrl = URL.createObjectURL(f);
      if (videoExts.test(f.name) || f.type.startsWith('video/')) {
        if (!webCompletedRecordings.some(r => r.name === f.name && r.size === f.size)) {
          webCompletedRecordings.unshift({
            name: sanitizeText(f.name),
            path: blobUrl,
            size: f.size,
            modified: (f.lastModified || Date.now()) / 1000,
            isBlob: true
          });
          addedVideos++;
        }
      } else if (imgExts.test(f.name) || f.type.startsWith('image/')) {
        if (!webLocalCaptures.some(c => c.name === f.name && c.size === f.size)) {
          webLocalCaptures.unshift({
            name: sanitizeText(f.name),
            path: blobUrl,
            size: f.size,
            modified: (f.lastModified || Date.now()) / 1000,
            isBlob: true
          });
          addedImgs++;
        }
      }
    });

    if (window.recorderUI) window.recorderUI.loadData();
    if (window.editorUI) window.editorUI.loadSources();
    if (window.app && (addedVideos > 0 || addedImgs > 0)) {
      window.app.showToast(`로컬 영상 ${addedVideos}개, 이미지 ${addedImgs}개를 불러왔습니다.`, 'success');
    }
  }

  // 웹버전 전용 DOM 및 프로토타입 패치 (PC 클라이언트에는 전혀 실행되지 않음!)
  function applyWebOnlyEnhancements() {
    if (!window.__IS_STATIC_WEB__) return;

    // 1. 설정 탭 내 민감 UI (네이버 쿠키 / GitHub 토큰 입력란) 숨김 처리 (보안 강화)
    const settingsTab = document.getElementById('settings-tab');
    if (settingsTab) {
      const cookieBox = document.getElementById('cookieInput');
      if (cookieBox && cookieBox.closest('.settings-card, .panel-section')) {
        const card = cookieBox.closest('.settings-card, .panel-section');
        card.innerHTML = `
          <div style="padding: 14px; background: rgba(0,255,163,0.06); border: 1px solid rgba(0,255,163,0.2); border-radius: 8px;">
            <div style="font-weight: 700; color: var(--accent-color); margin-bottom: 6px;">퍼블릭 웹 독립 보안 모드 동작 중</div>
            <div style="font-size: 12.5px; color: var(--text-muted); line-height: 1.5;">
              웹버전은 보안상 네이버 계정 쿠키나 GitHub 토큰을 요구하거나 서버에 저장하지 않습니다.<br>
              즐겨찾기, 재생목록, 알고리즘 키워드 등 모든 개인 데이터는 현재 사용 중인 브라우저 내부(LocalStorage)에만 안전하게 보관됩니다.
            </div>
          </div>
          ${window.AndroidChzzk ? '' : `
          <div id="webApkDownloadCard" style="margin-top: 12px; padding: 14px; background: rgba(56,189,248,0.07); border: 1px solid rgba(56,189,248,0.24); border-radius: 8px; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;">
            <div style="min-width: 0; flex: 1 1 200px;">
              <div style="font-weight: 700; color: #38bdf8; margin-bottom: 4px; display: flex; align-items: center; gap: 6px;">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"/><line x1="12" y1="18" x2="12.01" y2="18"/></svg>
                <span>Android 전용 앱 (APK) 다운로드</span>
              </div>
              <div style="font-size: 12px; color: var(--text-muted); line-height: 1.45;">
                모바일 기기에서 더 안정적인 숏폼·멀티뷰·내부저장소 녹화를 사용하려면 최신 APK를 설치하세요.
              </div>
            </div>
            <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
              <a id="webApkDownloadBtn" href="https://github.com/BooDLEi/TheChzzk-WEB/releases/latest/download/TheChzzk.apk" target="_blank" rel="noopener noreferrer" download="TheChzzk.apk" class="btn btn-sm btn-primary" style="display: inline-flex; align-items: center; gap: 6px; text-decoration: none;">
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                <span>최신 APK 받기</span>
              </a>
            </div>
          </div>
          `}
        `;
      }
      const tokenBox = document.getElementById('updateGithubTokenInput');
      if (tokenBox && tokenBox.closest('.settings-card, .panel-section')) {
        tokenBox.closest('.settings-card, .panel-section').style.display = 'none';
      }
    }

    // 2. 녹화 보관함 상단: 웹버전(폴더 스캔) vs APK(내부저장소 경로 안내) 구분 적용
    const openFolderBtn = document.getElementById('openRecordingsFolderBtn');
    if (openFolderBtn) {
      if (window.AndroidChzzk) {
        openFolderBtn.title = '저장 위치: 내부저장소/TheChzzk/recordings 및 captures';
        const spanEl = openFolderBtn.querySelector('span');
        if (spanEl) spanEl.textContent = '저장 위치 확인';
      } else {
        openFolderBtn.title = '내 기기에서 녹화 폴더 지정 또는 로컬 영상 파일 스캔하기 (웹 전용)';
        const spanEl = openFolderBtn.querySelector('span');
        if (spanEl) spanEl.textContent = '녹화 폴더 지정 / 불러오기';
      }
    }

    // 3. 편집기 상단: 웹버전 전용 [탐색기에서 열기] 버튼 동적 주입
    const editorOpenRecBtn = document.getElementById('openRecorderToSelectBtn');
    if (editorOpenRecBtn && editorOpenRecBtn.parentElement && !document.getElementById('webOnlyEditorUploadBtn')) {
      const uploadBtn = document.createElement('button');
      uploadBtn.id = 'webOnlyEditorUploadBtn';
      uploadBtn.className = 'btn btn-sm btn-secondary';
      uploadBtn.style.cssText = 'display: inline-flex; align-items: center; gap: 5px; font-size: 12px; padding: 6px 12px;';
      uploadBtn.title = '내 기기 탐색기에서 영상 파일 직접 불러오기 (웹 전용)';
      uploadBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><span>탐색기에서 열기</span>`;
      uploadBtn.onclick = () => {
        let inp = document.getElementById('webOnlyEditorFileInput');
        if (!inp) {
          inp = document.createElement('input');
          inp.type = 'file';
          inp.id = 'webOnlyEditorFileInput';
          inp.accept = 'video/*';
          inp.style.display = 'none';
          inp.onchange = (e) => {
            if (window.editorUI && typeof window.editorUI.handleLocalFileUpload === 'function') {
              window.editorUI.handleLocalFileUpload(e);
            }
          };
          document.body.appendChild(inp);
        }
        inp.click();
      };
      editorOpenRecBtn.parentElement.insertBefore(uploadBtn, editorOpenRecBtn.nextSibling);
    }

    // 4. RecorderUI 미리보기 & 썸네일: blob: URL 또는 안드로이드 로컬 파일 URL 안전 처리
    if (window.RecorderUI && !window.RecorderUI.prototype._webPatched) {
      const origPreview = window.RecorderUI.prototype.previewFile;
      window.RecorderUI.prototype.previewFile = function(encPath, escName) {
        const filePath = decodeURIComponent(encPath);
        if (filePath.startsWith('blob:') || filePath.startsWith('http') || filePath.startsWith('file://')) {
          this.currentPreviewPath = filePath;
          if (this.recordPreviewFileName) this.recordPreviewFileName.textContent = decodeURIComponent(escName);
          if (this.recordPreviewMeta) this.recordPreviewMeta.textContent = `파일: ${filePath}`;
          if (this.recordPreviewVideo) {
            this.recordPreviewVideo.src = filePath;
            this.recordPreviewVideo.play().catch(() => {});
          }
          if (this.recordPreviewModal) this.recordPreviewModal.classList.add('active');
          return;
        }
        return origPreview.call(this, encPath, escName);
      };

      const origCapture = window.RecorderUI.prototype.openCaptureModal;
      window.RecorderUI.prototype.openCaptureModal = function(filePath, fileName, size, modified) {
        if (filePath && (filePath.startsWith('blob:') || filePath.startsWith('http'))) {
          this.currentCaptureItem = { path: filePath, name: fileName, size, modified };
          if (this.capturePreviewFileName) this.capturePreviewFileName.textContent = fileName || '캡처 이미지';
          if (this.capturePreviewImg) this.capturePreviewImg.src = filePath;
          if (this.capturePreviewMeta) {
            this.capturePreviewMeta.textContent = `${fileName} (${this.formatBytes(size || 0)}) - ${this.formatDate(modified || 0)}`;
          }
          if (this.capturePreviewDownloadLink) {
            this.capturePreviewDownloadLink.href = filePath;
            this.capturePreviewDownloadLink.download = fileName;
          }
          if (this.capturePreviewModal) this.capturePreviewModal.classList.add('active');
          return;
        }
        return origCapture.call(this, filePath, fileName, size, modified);
      };

      const fixBlobMediaMarkup = (html, item) => {
        if (!item || !item.path || !item.path.startsWith('blob:')) return html;
        const enc = encodeURIComponent(item.path);
        return html
          .replace(`/api/media/stream?path=${enc}`, item.path)
          .replace(`/api/media/thumbnail?path=${enc}`, './static/img/favicon.png');
      };

      const origCardHtml = window.RecorderUI.prototype.renderCardHtml;
      window.RecorderUI.prototype.renderCardHtml = function(item) {
        return fixBlobMediaMarkup(origCardHtml.call(this, item), item);
      };

      const origTableHtml = window.RecorderUI.prototype.renderTableRowHtml;
      window.RecorderUI.prototype.renderTableRowHtml = function(item) {
        return fixBlobMediaMarkup(origTableHtml.call(this, item), item);
      };

      window.RecorderUI.prototype._webPatched = true;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(applyWebOnlyEnhancements, 200);
  });

  // Override window.fetch cleanly (PC 클라이언트 실행 시 절대 웹 폴리필로 강제 전환하지 않음)
  window.fetch = async function(input, init) {
    const urlStr = (typeof input === 'string') ? input : (input && input.url ? input.url : '');

    if (urlStr.startsWith('/api/') && window.__IS_STATIC_WEB__) {
      return handleVirtualApi(urlStr, init);
    }

    return originalFetch(input, init);
  };

  window.webBackendPolyfill = {
    generateYoutubeEmbedHtml,
    isStaticWeb: () => window.__IS_STATIC_WEB__,
    getWebRecordings: () => webCompletedRecordings,
    pickWebRecordingFolder
  };
})();
