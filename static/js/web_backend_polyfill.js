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

  // 단일 소스 버전 메타데이터 (package_web.py가 mobile_release.json에서 자동 주입)
  const MOBILE_RELEASE_META = (window.__MOBILE_RELEASE__ && typeof window.__MOBILE_RELEASE__ === 'object')
    ? window.__MOBILE_RELEASE__
    : { webVersion: '1.8.2', apkVersionName: '1.7.0', apkVersionCode: 157 };

  // Android 단일 이벤트 버스 (window.__onAndroidEvent)
  const androidEventListeners = new Set();
  window.addAndroidEventListener = function(fn) {
    if (typeof fn !== 'function') return () => {};
    androidEventListeners.add(fn);
    return () => androidEventListeners.delete(fn);
  };
  window.__onAndroidEvent = function(evt) {
    if (!evt || typeof evt !== 'object') return;
    androidEventListeners.forEach((fn) => {
      try { fn(evt); } catch (_) {}
    });
    try {
      window.dispatchEvent(new CustomEvent('thechzzk:android-event', { detail: evt }));
    } catch (_) {}
  };

  // 기존 구형 서비스 워커 캐시 1회성 클린업 (PC 무영향)
  if (window.__IS_STATIC_WEB__ && !hasAndroidBridge && window.location.protocol.startsWith('http')) {
    try {
      if (!localStorage.getItem('thechzzk_legacy_sw_cleaned_v1')) {
        let didClean = false;
        if ('serviceWorker' in navigator) {
          navigator.serviceWorker.getRegistrations().then((regs) => {
            regs.forEach((r) => r.unregister());
          }).catch(() => {});
          didClean = true;
        }
        if (window.caches && caches.keys) {
          caches.keys().then((keys) => {
            keys.forEach((k) => caches.delete(k));
          }).catch(() => {});
          didClean = true;
        }
        if (didClean) localStorage.setItem('thechzzk_legacy_sw_cleaned_v1', '1');
      }
    } catch (_) {}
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

  // Android 1MB 청크 파일 쓰기 헬퍼 (대용량 화면 녹화/백업 OOM 방지)
  async function writeBlobViaAndroidChunks(dir, filename, blob) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.beginFileWrite !== 'function') {
      return { success: false, error: '안드로이드 청크 파일 쓰기 브릿지를 지원하지 않습니다.' };
    }
    const safeDir = (dir === 'recordings' || dir === 'captures' || dir === 'clips' || dir === 'backups') ? dir : '';
    if (!safeDir) {
      return { success: false, error: '허용되지 않은 저장 디렉터리입니다.' };
    }
    const cleanName = sanitizeText(filename || `file_${Date.now()}.bin`)
      .replace(/[\\/*?:"<>|]/g, '_')
      .replace(/\.\.+/g, '_');

    let token = '';
    try {
      const beginRes = JSON.parse(window.AndroidChzzk.beginFileWrite(safeDir, cleanName) || '{}');
      if (!beginRes.success || !beginRes.token) {
        return { success: false, error: beginRes.error || '파일 쓰기 세션을 시작하지 못했습니다.' };
      }
      token = beginRes.token;
      const CHUNK_SIZE = 1024 * 1024; // 1MB
      for (let offset = 0; offset < blob.size; offset += CHUNK_SIZE) {
        const chunk = blob.slice(offset, Math.min(offset + CHUNK_SIZE, blob.size));
        const b64 = await blobToBase64(chunk);
        const ok = window.AndroidChzzk.appendFileChunk(token, b64);
        if (!ok) {
          throw new Error('파일 청크 기록에 실패했습니다.');
        }
      }
      const finRes = JSON.parse(window.AndroidChzzk.finishFileWrite(token, false) || '{}');
      token = '';
      if (!finRes.success) {
        return { success: false, error: finRes.error || '파일 최종 저장에 실패했습니다.' };
      }
      return finRes;
    } catch (e) {
      if (token && typeof window.AndroidChzzk.finishFileWrite === 'function') {
        try { window.AndroidChzzk.finishFileWrite(token, true); } catch (_) {}
      }
      return { success: false, error: e && e.message ? e.message : '파일 저장 중 오류가 발생했습니다.' };
    }
  }

  function clearAndroidMediaAsync(target = 'media', timeoutMs = 15000) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.clearNativeMediaAsync !== 'function') {
      return Promise.resolve({ success: false, deletedCount: 0, unsupported: true });
    }
    return new Promise((resolve) => {
      const reqId = 'clr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(payload || { success: false, deletedCount: 0 });
      };
      const unsubscribe = window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'FILE_OP_DONE' && evt.reqId === reqId) {
          finish(evt.payload);
        }
      });
      const timer = setTimeout(() => {
        finish({ success: false, deletedCount: 0, error: '미디어 초기화 시간 초과' });
      }, timeoutMs);
      try {
        window.AndroidChzzk.clearNativeMediaAsync(reqId, target);
      } catch (e) {
        finish({ success: false, deletedCount: 0, error: e && e.message ? e.message : '미디어 초기화 호출 오류' });
      }
    });
  }

  function listAndroidMediaAsync(dir, timeoutMs = 10000) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.listMediaAsync !== 'function') {
      return Promise.resolve({ success: false, unsupported: true });
    }
    return new Promise((resolve) => {
      const reqId = 'lst_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(payload || { success: false });
      };
      const unsubscribe = window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'FILE_OP_DONE' && evt.reqId === reqId) {
          finish(evt.payload);
        }
      });
      const timer = setTimeout(() => {
        finish({ success: false, error: '파일 목록 조회 시간 초과' });
      }, timeoutMs);
      try {
        window.AndroidChzzk.listMediaAsync(reqId, dir);
      } catch (e) {
        finish({ success: false, error: e && e.message ? e.message : '파일 목록 조회 오류' });
      }
    });
  }

  function cutAndroidMp4Async(inputPathOrUrl, segments, outputFilename, timeoutMs = 180000) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.cutMp4Async !== 'function') {
      return Promise.resolve({ success: false, error: '네이티브 컷편집 브릿지를 지원하지 않습니다.' });
    }
    return new Promise((resolve) => {
      const reqId = 'cut_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const finish = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(payload || { success: false, error: '컷편집 응답 없음' });
      };
      const unsubscribe = window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'FILE_OP_DONE' && evt.reqId === reqId) {
          finish(evt.payload);
        }
      });
      const timer = setTimeout(() => {
        finish({ success: false, error: '컷편집 처리 시간 초과' });
      }, timeoutMs);
      try {
        window.AndroidChzzk.cutMp4Async(reqId, String(inputPathOrUrl || ''), JSON.stringify(segments || []), String(outputFilename || 'cut_clip.mp4'));
      } catch (e) {
        finish({ success: false, error: e && e.message ? e.message : '컷편집 호출 오류' });
      }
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

  const WEB_RELAY_URL = String(MOBILE_RELEASE_META.webRelayUrl || '').trim().replace(/\/+$/, '');
  const ytSourceLog = [];
  window.__ytSourceLog = ytSourceLog;

  function recordYtSource(endpoint, source, detail = '') {
    const tag = source === 'innertube' ? '[YT:InnerTube]' : '[YT:Fallback]';
    const entry = { ts: Date.now(), endpoint, source, detail: String(detail || '') };
    ytSourceLog.push(entry);
    if (ytSourceLog.length > 50) ytSourceLog.shift();
    try {
      console.log(`${tag} ${endpoint}${detail ? ' ' + detail : ''}`);
    } catch (_) {}
  }

  function androidFetchEx(url, options = {}) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.nativeFetchExAsync !== 'function') {
      return Promise.resolve({ success: false, allowed: false, status: 0, body: '', error: 'unsupported' });
    }
    const timeoutMs = Math.max(2000, Math.min(30000, Number(options.timeoutMs) || 10000));
    return new Promise((resolve) => {
      const reqId = 'netx_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const done = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsubscribe();
        resolve(payload || { success: false, allowed: false, status: 0, body: '' });
      };
      const unsubscribe = window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'NETWORK_RESPONSE' && evt.reqId === reqId) {
          done(evt.payload);
        }
      });
      const timer = setTimeout(() => {
        done({ success: false, allowed: true, status: 0, body: '', error: 'timeout' });
      }, timeoutMs + 1000);
      try {
        window.AndroidChzzk.nativeFetchExAsync(reqId, JSON.stringify({
          url: String(url || ''),
          method: String(options.method || 'GET').toUpperCase(),
          headers: (options.headers && typeof options.headers === 'object') ? options.headers : {},
          body: options.body !== undefined ? options.body : null,
          timeoutMs
        }));
      } catch (e) {
        done({ success: false, allowed: false, status: 0, body: '', error: e && e.message ? e.message : 'call error' });
      }
    });
  }

  function canUseInnerTube() {
    return Boolean(window.AndroidChzzk && window.YtInnerTube && typeof window.YtInnerTube.isAvailable === 'function' && window.YtInnerTube.isAvailable());
  }

  async function tryWebRelayText(targetUrl, timeoutMs = 4000) {
    if (!WEB_RELAY_URL || window.AndroidChzzk) return null;
    try {
      const relayReq = `${WEB_RELAY_URL}?url=${encodeURIComponent(targetUrl)}`;
      const res = await fetchWithTimeout(relayReq, { method: 'GET', credentials: 'omit', referrerPolicy: 'no-referrer' }, timeoutMs);
      if (!res || !res.ok) return null;
      return await res.text();
    } catch (_) {
      return null;
    }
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
    } else if (WEB_RELAY_URL) {
      try {
        const relayTxt = await tryWebRelayText(targetUrl, 4000);
        if (relayTxt) {
          const s = relayTxt.indexOf('{');
          const e = relayTxt.lastIndexOf('}');
          if (s !== -1 && e > s) return JSON.parse(relayTxt.slice(s, e + 1));
        }
      } catch (_) {}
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
      // 1순위 (모바일 웹/PWA): 설정된 Cloudflare Worker 전용 릴레이 우선 호출 (실패/미설정 시 즉시 폴백)
      if (WEB_RELAY_URL && !window.AndroidChzzk) {
        try {
          const relayTxt = await tryWebRelayText(targetUrl, 4000);
          if (relayTxt) {
            const parsed = JSON.parse(relayTxt);
            if (parsed && (parsed.code === 200 || parsed.content || parsed.period)) {
              return parsed;
            }
          }
        } catch (_) {}
      }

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
    var pendingCommand = null;
    var knownDuration = 0;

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
        fs: 0,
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
            if (pendingCommand) {
              var pc = pendingCommand;
              pendingCommand = null;
              try {
                if (pc.action === 'cueVideo' && pc.videoId && typeof player.cueVideoById === 'function') {
                  videoId = String(pc.videoId);
                  isPreloadOnly = true;
                  playingNotified = false;
                  errorTriggered = false;
                  player.mute();
                  player.cueVideoById(videoId, 0);
                  postParent({ type: 'yt_cued', videoId: videoId });
                  return;
                } else if (pc.action === 'loadVideo' && pc.videoId && typeof player.loadVideoById === 'function') {
                  videoId = String(pc.videoId);
                  isPreloadOnly = false;
                  manualPaused = false;
                  playingNotified = false;
                  errorTriggered = false;
                  if (pc.muted === true) player.mute();
                  else if (pc.muted === false) {
                    if (typeof player.unMute === 'function') player.unMute();
                    if (typeof pc.volume === 'number' && typeof player.setVolume === 'function') player.setVolume(Math.max(0, Math.min(100, Math.round(pc.volume))));
                  }
                  player.loadVideoById(videoId, pc.startSeconds || 0);
                  postParent({ type: 'yt_ready' });
                  return;
                }
              } catch (_) {}
            }
            if (isPreloadOnly) {
              try {
                player.mute();
                if (typeof player.cueVideoById === 'function') {
                  player.cueVideoById(videoId, 0);
                }
              } catch (_) {}
              postParent({ type: 'yt_preloaded', videoId: videoId });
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
            if (dur > 0 && isFinite(dur)) {
              knownDuration = dur;
            } else if (knownDuration > 0) {
              dur = knownDuration;
            }
            st = (typeof player.getPlayerState === 'function') ? player.getPlayerState() : -1;
            var vData = (typeof player.getVideoData === 'function') ? player.getVideoData() : null;
            isLive = !isShortMode && (knownDuration <= 0) && (Boolean(vData && vData.isLive) || (dur === 0 && st === 1));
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
            postParent({ type: 'yt_timeupdate', currentTime: cur, duration: isLive ? 0 : dur, isLive: isLive, playerState: st });
          }
        } catch(err) {}
      }, 500);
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

      if (!player || !isReady) {
        if (d.action === 'cueVideo' || d.action === 'loadVideo') {
          pendingCommand = d;
        }
        return;
      }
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
        } else if (d.action === 'cueVideo' && d.videoId && typeof player.cueVideoById === 'function') {
          videoId = String(d.videoId);
          knownDuration = 0;
          isPreloadOnly = true;
          manualPaused = true;
          errorTriggered = false;
          playingNotified = false;
          hideTapOverlay();
          var fbBoxCue = document.getElementById('ytFallbackBox');
          if (fbBoxCue) fbBoxCue.style.display = 'none';
          try { player.pauseVideo(); } catch (_) {}
          player.mute();
          player.cueVideoById(videoId, 0);
          postParent({ type: 'yt_cued', videoId: videoId });
        } else if (d.action === 'play') {
          isPreloadOnly = false;
          manualPaused = false;
          if (d.muted === true) {
            player.mute();
          } else if (d.muted === false) {
            if (typeof player.unMute === 'function') player.unMute();
            if (typeof d.volume === 'number' && typeof player.setVolume === 'function') {
              player.setVolume(Math.max(0, Math.min(100, Math.round(d.volume))));
            }
          }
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
          knownDuration = 0;
          isPreloadOnly = false;
          manualPaused = false;
          errorTriggered = false;
          playingNotified = false;
          hideTapOverlay();
          var fbBoxReset = document.getElementById('ytFallbackBox');
          if (fbBoxReset) fbBoxReset.style.display = 'none';
          if (d.muted === true) {
            player.mute();
          } else if (d.muted === false) {
            if (typeof player.unMute === 'function') player.unMute();
            if (typeof d.volume === 'number' && typeof player.setVolume === 'function') {
              player.setVolume(Math.max(0, Math.min(100, Math.round(d.volume))));
            }
          }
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
    if (path === '/api/system/version') {
      const activeVer = window.AndroidChzzk
        ? String(MOBILE_RELEASE_META.apkVersionName || '1.7.0')
        : String(MOBILE_RELEASE_META.webVersion || '1.8.2');
      return jsonResp({
        success: true,
        version: activeVer,
        platform: window.AndroidChzzk ? 'android_apk' : 'static_web',
        webVersion: String(MOBILE_RELEASE_META.webVersion || '1.8.2'),
        apkVersionName: String(MOBILE_RELEASE_META.apkVersionName || '1.7.0'),
        apkVersionCode: Number(MOBILE_RELEASE_META.apkVersionCode || 157),
        webMode: true
      });
    }
    if (path.startsWith('/api/system/update')) {
      const activeVer = window.AndroidChzzk
        ? String(MOBILE_RELEASE_META.apkVersionName || '1.7.0')
        : String(MOBILE_RELEASE_META.webVersion || '1.8.2');
      return jsonResp({
        success: true,
        hasUpdate: false,
        has_update: false,
        localVersion: activeVer,
        remoteVersion: activeVer,
        current_version: activeVer,
        latest_version: activeVer,
        webMode: true
      });
    }
    if (path === '/api/system/reset-data' && method === 'POST') {
      const target = String(urlObj.searchParams.get('target') || bodyObj.target || 'data').toLowerCase();
      const results = { data: 0, media: 0, login: 0 };

      const clearLocalUserData = (includeMultiview) => {
        let removed = 0;
        const keysToRemove = [];
        try {
          for (let idx = 0; idx < localStorage.length; idx++) {
            const k = localStorage.key(idx);
            if (!k) continue;
            if (k.startsWith(LS_PREFIX)) {
              keysToRemove.push(k);
            } else if (includeMultiview && (k === 'chzzk_multiview_state_v2' || k === 'chzzk_mv_custom_presets_v1')) {
              keysToRemove.push(k);
            }
          }
          keysToRemove.forEach((k) => {
            try { localStorage.removeItem(k); removed++; } catch (_) {}
          });
        } catch (_) {}
        cachedLivesList = [];
        cachedLivesTs = 0;
        [liveDetailCache, chatAccessCache, emojiPackCache, ytChannelMetaCache, ytOembedCache, commentTokenVideoMap, channelChatIdMap].forEach((m) => {
          Object.keys(m).forEach((k) => { delete m[k]; });
        });
        return removed;
      };

      const clearLocalMedia = async () => {
        if (window.AndroidChzzk && typeof window.AndroidChzzk.clearNativeMediaAsync === 'function') {
          const r = await clearAndroidMediaAsync('media');
          return Number(r && r.deletedCount) || 0;
        }
        let count = 0;
        [webCompletedRecordings, webCompletedClips, webLocalCaptures].forEach((arr) => {
          arr.forEach((item) => {
            if (item && item.path && String(item.path).startsWith('blob:')) {
              try { URL.revokeObjectURL(item.path); } catch (_) {}
            }
            count++;
          });
          arr.splice(0, arr.length);
        });
        return count;
      };

      if (target === 'data') {
        results.data = clearLocalUserData(false);
      } else if (target === 'media') {
        results.media = await clearLocalMedia();
      } else if (target === 'login') {
        results.login = 0;
      } else if (target === 'factory') {
        results.data = clearLocalUserData(true);
        results.media = await clearLocalMedia();
        try {
          if (window.caches && caches.keys) {
            const cKeys = await caches.keys();
            await Promise.all(cKeys.map((k) => caches.delete(k)));
          }
        } catch (_) {}
      } else {
        return jsonResp({ success: false, error: '알 수 없는 초기화 대상입니다.' }, 400);
      }

      return jsonResp({ success: true, target, results, webMode: true });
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
      let usedInnerTubeShorts = false;
      if (canUseInnerTube()) {
        try {
          const seedForIt = reqKw || kws[pageNum % Math.max(1, kws.length)] || '치지직';
          const itShorts = await window.YtInnerTube.getShorts({
            keyword: reqChannelId ? '' : seedForIt,
            channelId: reqChannelId,
            page: pageNum
          });
          if (itShorts && Array.isArray(itShorts.shorts) && itShorts.shorts.length > 0) {
            shorts = itShorts.shorts;
            usedInnerTubeShorts = true;
            recordYtSource('/api/youtube/shorts', 'innertube', `count=${shorts.length}`);
          } else {
            recordYtSource('/api/youtube/shorts', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/shorts', 'fallback', 'error');
        }
      }
      if (!usedInnerTubeShorts && reqChannelId) {
        const chData = await invidiousFetchJson(`/api/v1/channels/${reqChannelId}/shorts?hl=ko`);
        const chRaw = (chData && Array.isArray(chData.videos)) ? chData.videos : (Array.isArray(chData) ? chData : []);
        shorts = chRaw.map(mapInvidiousVideo).filter(v => v.videoId && (!v.lengthSeconds || v.lengthSeconds <= 90));
        if (shorts.length === 0) {
          const pCh = await pipedFetchJson(`/channel/${reqChannelId}`);
          if (pCh && Array.isArray(pCh.relatedStreams)) {
            shorts = pCh.relatedStreams.map(mapPipedVideo).filter(v => v.videoId && v.lengthSeconds > 0 && v.lengthSeconds <= 68);
          }
        }
      } else if (!usedInnerTubeShorts) {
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
      if (canUseInnerTube()) {
        try {
          const itRec = await window.YtInnerTube.getRecommendations(kws);
          if (itRec && Array.isArray(itRec.videos) && itRec.videos.length > 0) {
            videos = itRec.videos;
            recordYtSource('/api/youtube/recommendations', 'innertube', `count=${videos.length}`);
          } else {
            recordYtSource('/api/youtube/recommendations', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/recommendations', 'fallback', 'error');
        }
      }
      if (videos.length === 0) {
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
      }
      await localizeVideosWithOEmbed(videos, 24);
      return jsonResp({ success: true, videos });
    }
    if (path === '/api/youtube/search') {
      const q = urlObj.searchParams.get('query') || urlObj.searchParams.get('q') || '';
      const cont = urlObj.searchParams.get('continuation') || '';
      let videos = [];
      let channels = [];
      let nextContinuation = null;
      if (canUseInnerTube()) {
        try {
          const itSearch = await window.YtInnerTube.search(q, { continuation: cont || undefined });
          if (itSearch && ((Array.isArray(itSearch.videos) && itSearch.videos.length > 0) || (Array.isArray(itSearch.channels) && itSearch.channels.length > 0))) {
            videos = itSearch.videos || [];
            channels = itSearch.channels || [];
            nextContinuation = itSearch.continuation || null;
            channels.forEach(c => {
              if (c.channelId && c.thumbnail && !c.thumbnail.includes('favicon.png')) {
                ytChannelMetaCache[c.channelId] = { ts: Date.now(), channelId: c.channelId, channelName: c.channelName, avatar: c.thumbnail, subscriberCount: c.subscriberCount || '' };
              }
            });
            recordYtSource('/api/youtube/search', 'innertube', `v=${videos.length},c=${channels.length}`);
          } else {
            recordYtSource('/api/youtube/search', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/search', 'fallback', 'error');
        }
      }
      if (videos.length === 0 && channels.length === 0) {
        let raw = await invidiousFetchJson(`/api/v1/search?q=${encodeURIComponent(q)}&region=KR&hl=ko`);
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
      }
      videos.forEach(v => {
        if (v.channelId && !v.channelThumbnail && ytChannelMetaCache[v.channelId]) {
          v.channelThumbnail = ytChannelMetaCache[v.channelId].avatar || '';
          v.channelImageUrl = v.channelThumbnail;
        }
      });
      await localizeVideosWithOEmbed(videos, 24);
      return jsonResp({ success: true, query: q, videos, channels, total: videos.length, continuation: nextContinuation });
    }
    if (path.startsWith('/api/youtube/related/')) {
      const vid = cleanYtId(path.split('/').pop());
      let related = [];
      if (canUseInnerTube()) {
        try {
          const itNext = await window.YtInnerTube.getNext(vid, { includeComments: false });
          if (itNext && Array.isArray(itNext.related) && itNext.related.length > 0) {
            related = itNext.related;
            recordYtSource('/api/youtube/related', 'innertube', `count=${related.length}`);
          } else {
            recordYtSource('/api/youtube/related', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/related', 'fallback', 'error');
        }
      }
      if (related.length === 0) {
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
    if (path.startsWith('/api/youtube/video-meta/')) {
      const vid = cleanYtId(path.split('/').pop());
      if (!vid) return jsonResp({ success: false });
      window.__ytVideoMetaCache = window.__ytVideoMetaCache || {};
      if (window.__ytVideoMetaCache[vid]) {
        return jsonResp({ success: true, ...window.__ytVideoMetaCache[vid] });
      }
      let meta = null;
      if (canUseInnerTube() && typeof window.YtInnerTube.getVideoMeta === 'function') {
        try {
          const itMeta = await window.YtInnerTube.getVideoMeta(vid);
          if (itMeta && (itMeta.channelName || itMeta.channelId || itMeta.title)) {
            meta = {
              videoId: vid,
              title: sanitizeText(itMeta.title || ''),
              channelName: sanitizeText(itMeta.channelName || ''),
              channelId: String(itMeta.channelId || '').trim(),
              channelAvatar: itMeta.channelAvatar || '',
              viewCount: sanitizeText(itMeta.viewCount || ''),
              dateText: formatKoreanRelativeTime(itMeta.dateText || ''),
              description: sanitizeText(itMeta.description || '')
            };
            recordYtSource('/api/youtube/video-meta', 'innertube', `vid=${vid}`);
          }
        } catch (_) {}
      }
      if (!meta) {
        try {
          const invData = await invidiousFetchJson(`/api/v1/videos/${vid}`, 10000);
          if (invData && (invData.author || invData.authorId || invData.title)) {
            const avatar = Array.isArray(invData.authorThumbnails) && invData.authorThumbnails.length > 0
              ? (invData.authorThumbnails[invData.authorThumbnails.length - 1].url || invData.authorThumbnails[0].url || '')
              : '';
            meta = {
              videoId: vid,
              title: sanitizeText(invData.title || ''),
              channelName: sanitizeText(invData.author || ''),
              channelId: String(invData.authorId || '').trim(),
              channelAvatar: avatar,
              viewCount: invData.viewCount ? `조회수 ${Number(invData.viewCount).toLocaleString()}회` : '',
              dateText: formatKoreanRelativeTime(invData.publishedText || ''),
              description: sanitizeText(invData.description || '')
            };
            recordYtSource('/api/youtube/video-meta', 'fallback', `invidious:${vid}`);
          }
        } catch (_) {}
      }
      if (!meta) {
        try {
          const oembedRes = await proxyFetchJson(`https://www.youtube.com/oembed?url=${encodeURIComponent('https://www.youtube.com/watch?v=' + vid)}&format=json`);
          if (oembedRes && (oembedRes.author_name || oembedRes.title)) {
            meta = {
              videoId: vid,
              title: sanitizeText(oembedRes.title || ''),
              channelName: sanitizeText(oembedRes.author_name || ''),
              channelId: '',
              channelAvatar: '',
              viewCount: '',
              dateText: '',
              description: ''
            };
          }
        } catch (_) {}
      }
      if (meta) {
        window.__ytVideoMetaCache[vid] = meta;
        return jsonResp({ success: true, ...meta });
      }
      return jsonResp({ success: false, videoId: vid });
    }
    if (path.startsWith('/api/youtube/comments/')) {
      const vid = cleanYtId(path.split('/').pop());
      const cont = urlObj.searchParams.get('continuation') || '';

      let comments = [];
      let nextCont = null;
      let itVideoInfo = null;
      if (canUseInnerTube()) {
        try {
          const itNext = await window.YtInnerTube.getNext(vid, { continuation: cont || undefined, includeComments: true });
          if (itNext && Array.isArray(itNext.comments) && itNext.comments.length > 0) {
            comments = itNext.comments.map(c => ({
              ...c,
              author: sanitizeText(c.author || '익명'),
              content: sanitizeText(c.content || ''),
              published: formatKoreanRelativeTime(c.published || '')
            }));
            nextCont = itNext.continuationToken || null;
            if (nextCont) commentTokenVideoMap[nextCont] = vid;
            if (itNext.videoInfo && (itNext.videoInfo.title || itNext.videoInfo.description)) {
              itVideoInfo = {
                title: sanitizeText(itNext.videoInfo.title || ''),
                description: sanitizeText(itNext.videoInfo.description || ''),
                viewCount: sanitizeText(itNext.videoInfo.viewCount || ''),
                dateText: formatKoreanRelativeTime(itNext.videoInfo.dateText || '')
              };
            }
            recordYtSource('/api/youtube/comments', 'innertube', `count=${comments.length}`);
          } else {
            recordYtSource('/api/youtube/comments', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/comments', 'fallback', 'error');
        }
      }

      if (comments.length > 0) {
        return jsonResp({
          success: true,
          comments,
          continuationToken: nextCont,
          hasMore: Boolean(nextCont),
          videoInfo: itVideoInfo || {}
        });
      }

      const ep = `/api/v1/comments/${vid}?hl=ko` + (cont ? `&continuation=${encodeURIComponent(cont)}` : '');
      const [cData, vData, oemData] = await Promise.all([
        invidiousFetchJson(ep),
        cont ? Promise.resolve(null) : invidiousFetchJson(`/api/v1/videos/${vid}?hl=ko`),
        cont ? Promise.resolve(null) : fetchYoutubeOembed(vid)
      ]);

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

      let videos = [];
      let avatar = '';
      let chName = '';
      let subCount = '';
      if (canUseInnerTube()) {
        try {
          const itCh = await window.YtInnerTube.getChannel(cid, { tab: 'videos' });
          if (itCh && Array.isArray(itCh.videos) && itCh.videos.length > 0) {
            videos = itCh.videos;
            avatar = itCh.avatar && !itCh.avatar.includes('favicon.png') ? itCh.avatar : '';
            chName = sanitizeText(itCh.channelName || '');
            subCount = sanitizeText(itCh.subscriberCount || '');
            if (cid && (avatar || chName)) {
              ytChannelMetaCache[cid] = { ts: Date.now(), channelId: cid, channelName: chName, avatar, subscriberCount: subCount };
            }
            recordYtSource('/api/youtube/channel', 'innertube', `count=${videos.length}`);
          } else {
            recordYtSource('/api/youtube/channel', 'fallback', 'empty');
          }
        } catch (_) {
          recordYtSource('/api/youtube/channel', 'fallback', 'error');
        }
      }

      if (videos.length === 0) {
        const [chMeta, data] = await Promise.all([
          fetchYoutubeChannelMetaCached(cid),
          invidiousFetchJson(`/api/v1/channels/${cid}/videos?hl=ko`)
        ]);
        videos = (data && Array.isArray(data.videos)) ? data.videos.map(mapInvidiousVideo) : [];
        avatar = chMeta.avatar || avatar;
        chName = chMeta.channelName || chName;
        subCount = chMeta.subscriberCount || subCount;
      }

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
      if (window.recorderUI && typeof window.recorderUI.loadJobs === 'function') window.recorderUI.loadJobs();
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
        if (window.recorderUI && typeof window.recorderUI.loadJobs === 'function') window.recorderUI.loadJobs();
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
        if (window.recorderUI && typeof window.recorderUI.loadJobs === 'function') window.recorderUI.loadJobs();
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
        if (window.recorderUI && typeof window.recorderUI.loadJobs === 'function') window.recorderUI.loadJobs();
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
      if (window.AndroidChzzk) {
        if (typeof window.AndroidChzzk.listMediaAsync === 'function') {
          const r = await listAndroidMediaAsync('recordings');
          if (r && r.success) return jsonResp({ recordings: r.items || r.recordings || [] });
        }
        if (typeof window.AndroidChzzk.listNativeRecordings === 'function') {
          try {
            return jsonResp(JSON.parse(window.AndroidChzzk.listNativeRecordings()));
          } catch (e) {}
        }
      }
      return jsonResp({ recordings: webCompletedRecordings });
    }

    if (path === '/api/captures') {
      if (window.AndroidChzzk) {
        if (typeof window.AndroidChzzk.listMediaAsync === 'function') {
          const r = await listAndroidMediaAsync('captures');
          if (r && r.success) return jsonResp({ captures: r.items || r.captures || [] });
        }
        if (typeof window.AndroidChzzk.listNativeCaptures === 'function') {
          try {
            return jsonResp(JSON.parse(window.AndroidChzzk.listNativeCaptures()));
          } catch (e) {}
        }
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

    if (path === '/api/recordings/save-screen' && method === 'POST') {
      const rawFname = urlObj.searchParams.get('filename') || `screen_${Date.now()}.webm`;
      const safeName = sanitizeText(rawFname).replace(/[\\/*?:"<>|]/g, '_').replace(/\.\.+/g, '_');
      if (!bodyBlob || bodyBlob.size === 0) {
        return jsonResp({ success: false, error: '저장할 화면 녹화 데이터가 비어 있습니다.' });
      }
      if (window.AndroidChzzk && typeof window.AndroidChzzk.beginFileWrite === 'function') {
        const resObj = await writeBlobViaAndroidChunks('recordings', safeName, bodyBlob);
        if (!resObj.success) {
          return jsonResp({ success: false, error: resObj.error || '안드로이드 화면 녹화 저장 실패' });
        }
        if (window.recorderUI) window.recorderUI.loadRecordings().then(() => window.recorderUI.render());
        if (window.editorUI && typeof window.editorUI.loadSources === 'function') window.editorUI.loadSources();
        return jsonResp({
          success: true,
          filename: resObj.filename || safeName,
          filePath: resObj.path || '',
          size: resObj.size || bodyBlob.size
        });
      }

      let savedToDir = false;
      if (selectedDirectoryHandle && typeof selectedDirectoryHandle.getFileHandle === 'function') {
        try {
          const fh = await selectedDirectoryHandle.getFileHandle(safeName, { create: true });
          const writable = await fh.createWritable();
          await writable.write(bodyBlob);
          await writable.close();
          savedToDir = true;
        } catch (_) {}
      }

      const scrBlobUrl = URL.createObjectURL(bodyBlob);
      if (!savedToDir) {
        const a = document.createElement('a');
        a.href = scrBlobUrl;
        a.download = safeName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }

      webCompletedRecordings.unshift({
        name: safeName,
        path: scrBlobUrl,
        size: bodyBlob.size,
        modified: Date.now() / 1000,
        isBlob: true
      });
      if (window.recorderUI) window.recorderUI.loadRecordings().then(() => window.recorderUI.render());
      if (window.editorUI && typeof window.editorUI.loadSources === 'function') window.editorUI.loadSources();
      return jsonResp({
        success: true,
        filename: safeName,
        filePath: scrBlobUrl,
        size: bodyBlob.size,
        savedToDir
      });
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
      if (window.AndroidChzzk) {
        if (typeof window.AndroidChzzk.listMediaAsync === 'function') {
          const r = await listAndroidMediaAsync('clips');
          if (r && r.success) return jsonResp({ clips: r.items || r.clips || [] });
        }
        if (typeof window.AndroidChzzk.listNativeClips === 'function') {
          try {
            return jsonResp(JSON.parse(window.AndroidChzzk.listNativeClips()));
          } catch (e) {}
        }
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

  // ================= 웹/APK 전용: 사용자 데이터 JSON 백업 내보내기 / 복원 (M-05) =================
  async function exportUserDataBackup() {
    if (!window.__IS_STATIC_WEB__) return { success: false, error: '정적 웹/APK 전용 기능입니다.' };
    try {
      const data = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.startsWith(LS_PREFIX)) {
          data[k] = localStorage.getItem(k);
        }
      }
      const payload = {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        app: 'TheChzzk',
        platform: window.AndroidChzzk ? 'android_apk' : 'static_web',
        data
      };
      const jsonText = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const filename = `TheChzzk_backup_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.json`;

      if (window.AndroidChzzk && typeof window.AndroidChzzk.beginFileWrite === 'function') {
        const res = await writeBlobViaAndroidChunks('backups', filename, blob);
        if (res.success) {
          if (window.app) window.app.showToast(`백업 파일 저장 완료: 내부저장소/TheChzzk/backups/${res.filename || filename}`, 'success');
          return res;
        }
        if (window.app) window.app.showToast(res.error || '백업 파일 저장 실패', 'error');
        return res;
      }

      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 10000);
      if (window.app) window.app.showToast(`백업 파일이 다운로드되었습니다: ${filename}`, 'success');
      return { success: true, filename, keyCount: Object.keys(data).length };
    } catch (e) {
      if (window.app) window.app.showToast('데이터 백업 중 오류가 발생했습니다.', 'error');
      return { success: false, error: e && e.message ? e.message : '백업 오류' };
    }
  }

  function normalizeImportedChzzkBookmark(raw, fallbackChannelId = '') {
    if (!raw || typeof raw !== 'object') return null;
    const cid = String(raw.channelId || raw.channel_id || fallbackChannelId || '').trim();
    if (!cid || cid.length < 8 || !/^[a-zA-Z0-9_-]+$/.test(cid)) return null;
    const cname = sanitizeText(raw.channelName || raw.channel_name || cid);
    const cimg = (typeof raw.channelImageUrl === 'string' && raw.channelImageUrl.trim())
      ? raw.channelImageUrl.trim()
      : ((typeof raw.channel_image_url === 'string' && raw.channel_image_url.trim())
        ? raw.channel_image_url.trim()
        : './static/img/favicon.png');
    return {
      channelId: cid,
      channelName: cname,
      channelImageUrl: cimg,
      notify: raw.notify !== undefined ? Boolean(raw.notify) : (raw.notify_enabled !== undefined ? Boolean(raw.notify_enabled) : true),
      addedAt: raw.addedAt || raw.added_at || new Date().toISOString()
    };
  }

  function mergeChzzkBookmarksFromEntries(entries) {
    const existing = Array.isArray(lsGet('bookmarks', [])) ? lsGet('bookmarks', []) : [];
    const seen = new Set();
    const merged = [];
    existing.forEach(item => {
      const norm = normalizeImportedChzzkBookmark(item);
      if (norm && !seen.has(norm.channelId)) {
        seen.add(norm.channelId);
        merged.push(norm);
      }
    });

    let added = 0;
    let skipped = 0;
    (Array.isArray(entries) ? entries : []).forEach(item => {
      const norm = normalizeImportedChzzkBookmark(item);
      if (!norm) return;
      if (seen.has(norm.channelId)) {
        skipped++;
      } else {
        seen.add(norm.channelId);
        merged.push(norm);
        added++;
      }
    });

    lsSet('bookmarks', merged);
    return { added, skipped, total: merged.length };
  }

  function mergeYoutubeBookmarksFromEntries(entries) {
    const existing = Array.isArray(lsGet('yt_bookmarks', [])) ? lsGet('yt_bookmarks', []) : [];
    const seen = new Set();
    const merged = [];
    existing.forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cid = String(item.channelId || item.channel_id || '').trim();
      if (!cid || seen.has(cid)) return;
      seen.add(cid);
      merged.push(item);
    });

    let added = 0;
    (Array.isArray(entries) ? entries : []).forEach(item => {
      if (!item || typeof item !== 'object') return;
      const cid = String(item.channelId || item.channel_id || '').trim();
      if (!cid || seen.has(cid)) return;
      seen.add(cid);
      merged.push({
        channelId: cid,
        channelName: sanitizeText(item.channelName || item.name || cid),
        thumbnail: typeof item.thumbnail === 'string' ? item.thumbnail : (typeof item.avatar === 'string' ? item.avatar : ''),
        addedAt: item.addedAt || new Date().toISOString()
      });
      added++;
    });

    if (added > 0) lsSet('yt_bookmarks', merged);
    return { added, total: merged.length };
  }

  function extractPcBookmarkEntries(parsed) {
    if (Array.isArray(parsed)) {
      return parsed.map(x => normalizeImportedChzzkBookmark(x)).filter(Boolean);
    }
    if (parsed && typeof parsed === 'object') {
      const out = [];
      Object.keys(parsed).forEach(k => {
        if (k === '__proto__' || k === 'constructor' || k === 'prototype') return;
        const val = parsed[k];
        if (!val || typeof val !== 'object' || Array.isArray(val)) return;
        const looksLikeChannelKey = /^[a-f0-9]{16,64}$/i.test(k) || Boolean(val.channelId || val.channel_id || val.channelName || val.channel_name);
        if (!looksLikeChannelKey) return;
        const norm = normalizeImportedChzzkBookmark(val, k);
        if (norm) out.push(norm);
      });
      return out;
    }
    return [];
  }

  function refreshAppBookmarksAfterMerge() {
    if (window.app) {
      if (typeof window.app.fetchBookmarks === 'function') {
        window.app.fetchBookmarks();
      }
      if (typeof window.app.renderMobileHomeBookmarks === 'function') {
        window.app.renderMobileHomeBookmarks();
      }
    }
    if (window.youtubeUI && typeof window.youtubeUI.loadBookmarks === 'function') {
      try { window.youtubeUI.loadBookmarks(); } catch (_) {}
    }
  }

  async function importUserDataBackup(rawText) {
    if (!window.__IS_STATIC_WEB__) return { success: false, error: '정적 웹/APK 전용 기능입니다.' };
    try {
      const trimmed = String(rawText || '').trim();
      if (!trimmed) {
        const msg = '가져올 JSON 내용이 비어 있습니다.';
        if (window.app) window.app.showToast(msg, 'warning');
        return { success: false, error: msg };
      }
      const parsed = JSON.parse(trimmed);

      // Case A: Mobile backup JSON (schemaVersion === 1)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.schemaVersion === 1 && parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)) {
        if (parsed.mergeBookmarks === true) {
          let chzzkEntries = [];
          const rawBm = parsed.data[LS_PREFIX + 'bookmarks'];
          if (rawBm) {
            const bmParsed = (typeof rawBm === 'string') ? JSON.parse(rawBm) : rawBm;
            chzzkEntries = extractPcBookmarkEntries(bmParsed);
          }
          const chzzkRes = mergeChzzkBookmarksFromEntries(chzzkEntries);

          let ytAdded = 0;
          const rawYtBm = parsed.data[LS_PREFIX + 'yt_bookmarks'];
          if (rawYtBm) {
            try {
              const ytParsed = (typeof rawYtBm === 'string') ? JSON.parse(rawYtBm) : rawYtBm;
              const ytArr = Array.isArray(ytParsed) ? ytParsed : Object.values(ytParsed || {});
              ytAdded = mergeYoutubeBookmarksFromEntries(ytArr).added;
            } catch (_) {}
          }

          refreshAppBookmarksAfterMerge();
          const msg = ytAdded > 0
            ? `즐겨찾기 ${chzzkRes.added}개, 유튜브 ${ytAdded}개 병합 완료 (중복 ${chzzkRes.skipped}개 제외, 총 ${chzzkRes.total}개)`
            : `PC 즐겨찾기 ${chzzkRes.added}개 병합 완료 (중복 ${chzzkRes.skipped}개 제외, 총 ${chzzkRes.total}개)`;
          if (window.app) window.app.showToast(msg, 'success');
          return { success: true, mode: 'bookmarks_merge', ...chzzkRes, ytAdded };
        }

        let restoredCount = 0;
        const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);
        Object.keys(parsed.data).forEach((k) => {
          if (!k || forbiddenKeys.has(k) || !k.startsWith(LS_PREFIX)) return;
          const val = parsed.data[k];
          if (val === null || val === undefined) return;
          const serialized = (typeof val === 'string') ? val : JSON.stringify(val);
          localStorage.setItem(k, serialized);
          restoredCount++;
        });

        if (restoredCount === 0) {
          const msg = '복원할 유효한 더치지직 데이터 키가 없습니다.';
          if (window.app) window.app.showToast(msg, 'warning');
          return { success: false, error: msg };
        }

        const refreshedLives = lsGet('cached_lives', { ts: 0, lives: [] });
        cachedLivesList = Array.isArray(refreshedLives.lives) ? refreshedLives.lives : [];
        cachedLivesTs = refreshedLives.ts || 0;

        if (window.app) window.app.showToast(`백업 데이터 ${restoredCount}건을 복원했습니다. 화면을 새로고침합니다.`, 'success');
        setTimeout(() => { window.location.reload(); }, 900);
        return { success: true, mode: 'full_restore', restoredCount };
      }

      // Case B: PC bookmarks.json dict or array
      const pcEntries = extractPcBookmarkEntries(parsed);
      if (pcEntries.length > 0) {
        const res = mergeChzzkBookmarksFromEntries(pcEntries);
        refreshAppBookmarksAfterMerge();
        if (window.app) {
          window.app.showToast(`PC 즐겨찾기 ${res.added}개 병합 완료 (중복 ${res.skipped}개 제외, 총 ${res.total}개)`, 'success');
        }
        return { success: true, mode: 'pc_bookmarks_merge', ...res };
      }

      const msg = '유효한 더치지직 백업(schemaVersion: 1) 또는 PC bookmarks.json 형식이 아닙니다.';
      if (window.app) window.app.showToast(msg, 'error');
      return { success: false, error: msg };
    } catch (e) {
      const msg = 'JSON 백업 파일을 읽지 못했습니다. 파일 형식을 확인해 주세요.';
      if (window.app) window.app.showToast(msg, 'error');
      return { success: false, error: msg };
    }
  }

  function ensurePcFavoritesImportModal() {
    let modal = document.getElementById('pcFavoritesImportModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'pcFavoritesImportModal';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-content" style="max-width: 520px; width: calc(100% - 24px);">
        <div class="modal-header">
          <div class="modal-title" style="display: inline-flex; align-items: center; gap: 7px; font-size: 15px; font-weight: 800;">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
            <span>PC 즐겨찾기 가져오기</span>
          </div>
          <button type="button" class="modal-close-btn" id="pcFavModalCloseBtn" aria-label="닫기">&times;</button>
        </div>
        <div class="modal-body" style="padding: 16px; display: flex; flex-direction: column; gap: 10px;">
          <div style="font-size: 12px; color: var(--text-muted); line-height: 1.5;">
            PC 버전의 <code>bookmarks.json</code> 파일을 선택하거나 내용을 아래에 그대로 붙여넣으세요. 기존 모바일 즐겨찾기는 유지되며 중복 채널은 자동 제외됩니다.
          </div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm btn-secondary" id="pcFavPickFileBtn" style="display: inline-flex; align-items: center; gap: 5px;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
              <span>bookmarks.json 파일 선택</span>
            </button>
            <button type="button" class="btn btn-sm btn-secondary" id="pcFavPasteBtn" style="display: inline-flex; align-items: center; gap: 5px;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
              <span>클립보드 붙여넣기</span>
            </button>
          </div>
          <textarea id="pcFavJsonTextarea" rows="8" placeholder='{"channelId": {"channelId": "...", "channelName": "..."}}' style="width: 100%; box-sizing: border-box; resize: vertical; background: rgba(0,0,0,0.35); border: 1px solid rgba(255,255,255,0.12); border-radius: 8px; padding: 10px; color: #f8fafc; font-family: monospace; font-size: 12px; line-height: 1.4;"></textarea>
          <input type="file" id="pcFavFileInput" accept=".json,application/json" style="display: none;">
        </div>
        <div class="modal-footer" style="display: flex; justify-content: flex-end; gap: 8px; padding: 12px 16px; border-top: 1px solid rgba(255,255,255,0.08);">
          <button type="button" class="btn btn-sm btn-secondary" id="pcFavCancelBtn">취소</button>
          <button type="button" class="btn btn-sm btn-primary" id="pcFavSubmitBtn" style="display: inline-flex; align-items: center; gap: 5px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
            <span>병합 가져오기</span>
          </button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const closeModal = () => modal.classList.remove('active');
    const textarea = modal.querySelector('#pcFavJsonTextarea');
    const fileInput = modal.querySelector('#pcFavFileInput');

    modal.querySelector('#pcFavModalCloseBtn').addEventListener('click', closeModal);
    modal.querySelector('#pcFavCancelBtn').addEventListener('click', closeModal);
    modal.addEventListener('click', (ev) => { if (ev.target === modal) closeModal(); });

    modal.querySelector('#pcFavPickFileBtn').addEventListener('click', () => {
      fileInput.click();
    });
    fileInput.addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      ev.target.value = '';
      if (!f) return;
      try {
        textarea.value = await f.text();
      } catch (_) {
        if (window.app) window.app.showToast('파일을 읽지 못했습니다.', 'error');
      }
    });

    modal.querySelector('#pcFavPasteBtn').addEventListener('click', async () => {
      try {
        if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
          const clipText = await navigator.clipboard.readText();
          if (clipText) {
            textarea.value = clipText;
            if (window.app) window.app.showToast('클립보드 내용을 붙여넣었습니다.', 'info');
            return;
          }
        }
      } catch (_) {}
      if (window.app) window.app.showToast('입력란을 길게 눌러 직접 붙여넣어 주세요.', 'info');
      textarea.focus();
    });

    modal.querySelector('#pcFavSubmitBtn').addEventListener('click', async () => {
      const res = await importUserDataBackup(textarea.value);
      if (res && res.success) {
        textarea.value = '';
        closeModal();
      }
    });

    return modal;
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

      // 1-A. PC 전용 [로그인 세션 초기화] 카드 숨김 (H-01)
      const resetLoginRow = document.getElementById('resetLoginRow');
      if (resetLoginRow) {
        resetLoginRow.style.display = 'none';
      }

      // 1-B. 정적 웹/APK 전용 데이터 JSON 백업/복원 UI 주입 (M-05, SVG 아이콘 전용)
      const dataMgmtList = document.getElementById('dataManagementList');
      if (dataMgmtList && !document.getElementById('webBackupRestoreRow')) {
        const canReadNativeBackup = Boolean(window.AndroidChzzk && typeof window.AndroidChzzk.readLatestBackupFile === 'function');
        const backupRow = document.createElement('div');
        backupRow.id = 'webBackupRestoreRow';
        backupRow.style.cssText = 'display: flex; align-items: center; justify-content: space-between; padding: 12px 14px; background: rgba(56, 189, 248, 0.06); border: 1px solid rgba(56, 189, 248, 0.25); border-radius: var(--radius-sm); flex-wrap: wrap; gap: 10px;';
        backupRow.innerHTML = `
          <div style="min-width: 0; flex: 1 1 200px;">
            <strong style="font-size: 13.5px; color: #38bdf8;">데이터 백업 및 복원 (JSON)</strong>
            <div style="font-size: 12px; color: var(--text-muted); margin-top: 2px;">즐겨찾기, 유튜브 재생목록, 시청 기록, 키워드를 백업·복원하거나 PC 즐겨찾기(bookmarks.json)를 병합합니다.</div>
          </div>
          <div style="display: flex; gap: 6px; flex-wrap: wrap;">
            <button type="button" class="btn btn-sm btn-primary" id="webExportBackupBtn" style="display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
              <span>백업 내보내기</span>
            </button>
            <button type="button" class="btn btn-sm btn-secondary" id="webImportBackupBtn" style="display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              <span>백업 가져오기</span>
            </button>
            <button type="button" class="btn btn-sm btn-secondary" id="webImportPcBookmarksBtn" style="display: inline-flex; align-items: center; gap: 5px; white-space: nowrap;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
              <span>PC 즐겨찾기 가져오기</span>
            </button>
            ${canReadNativeBackup ? `
            <button type="button" class="btn btn-sm btn-secondary" id="apkLoadLatestBackupBtn" style="display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; border-color: rgba(56,189,248,0.45); color: #bae6fd;">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/><polyline points="12 11 12 17"/><polyline points="9 14 12 17 15 14"/></svg>
              <span>backups 폴더에서 최신 파일 불러오기</span>
            </button>` : ''}
          </div>
        `;
        dataMgmtList.insertBefore(backupRow, dataMgmtList.firstChild);

        const expBtn = document.getElementById('webExportBackupBtn');
        if (expBtn) expBtn.addEventListener('click', () => exportUserDataBackup());

        const impBtn = document.getElementById('webImportBackupBtn');
        if (impBtn) {
          impBtn.addEventListener('click', () => {
            let inp = document.getElementById('webBackupFileInput');
            if (!inp) {
              inp = document.createElement('input');
              inp.type = 'file';
              inp.id = 'webBackupFileInput';
              inp.accept = '.json,application/json';
              inp.style.display = 'none';
              inp.onchange = async (ev) => {
                const file = ev.target.files && ev.target.files[0];
                ev.target.value = '';
                if (!file) return;
                try {
                  const text = await file.text();
                  await importUserDataBackup(text);
                } catch (_) {
                  if (window.app) window.app.showToast('백업 파일을 읽지 못했습니다.', 'error');
                }
              };
              document.body.appendChild(inp);
            }
            inp.click();
          });
        }

        const pcBmBtn = document.getElementById('webImportPcBookmarksBtn');
        if (pcBmBtn) {
          pcBmBtn.addEventListener('click', () => {
            const modal = ensurePcFavoritesImportModal();
            modal.classList.add('active');
          });
        }

        const latestBtn = document.getElementById('apkLoadLatestBackupBtn');
        if (latestBtn) {
          latestBtn.addEventListener('click', async () => {
            try {
              const res = JSON.parse(window.AndroidChzzk.readLatestBackupFile() || '{}');
              if (!res.success || !res.content) {
                if (window.app) window.app.showToast(res.error || 'backups 폴더에서 JSON 파일을 찾지 못했습니다.', 'warning');
                return;
              }
              if (window.app) window.app.showToast(`파일 불러오는 중: ${res.filename}`, 'info');
              await importUserDataBackup(res.content);
            } catch (_) {
              if (window.app) window.app.showToast('최신 백업 파일 읽기 중 오류가 발생했습니다.', 'error');
            }
          });
        }
      }

      // 1-C. 프로그램 정보 영역 PC 전용 문구 -> 모바일/APK 런타임 정보로 치환 (H-05)
      const progInfoEl = document.getElementById('programInfoDetails');
      if (progInfoEl) {
        const isApk = Boolean(window.AndroidChzzk);
        const activeVer = isApk
          ? String(MOBILE_RELEASE_META.apkVersionName || '1.7.0')
          : String(MOBILE_RELEASE_META.webVersion || '1.8.2');
        const label = isApk ? 'Android APK' : 'Web Edition';
        const engineDesc = isApk
          ? 'Android WebView + Native Bridge (AndroidChzzk) + HLS.js + Native HLS/fMP4 Recorder'
          : 'Static Web PWA + Virtual Polyfill + HLS.js + Browser MediaRecorder';
        const safeActiveVer = String(activeVer).replace(/[&<>"']/g, '');
        progInfoEl.innerHTML = `
          <div><strong>앱 이름:</strong> 더치지직 (The Chzzk ${label})</div>
          <div><strong>현재 버전:</strong> <span id="infoVersionText">v${safeActiveVer} (${label})</span></div>
          <div><strong>공개 저장소:</strong> <a href="https://github.com/BooDLEi/TheChzzk-WEB" target="_blank" rel="noopener noreferrer" style="color: #38bdf8; text-decoration: underline;">https://github.com/BooDLEi/TheChzzk-WEB</a></div>
          <div><strong>플랫폼:</strong> 네이버 치지직 &amp; 유튜브 무광고 멀티뷰 통합 스튜디오</div>
          <div><strong>엔진:</strong> ${engineDesc}</div>
        `;
      }
    }

    // 2. 녹화 보관함 상단: 웹버전(폴더 스캔) vs APK(내부저장소 경로 안내 + 권한 미허용 시 원클릭 배너)
    const openFolderBtn = document.getElementById('openRecordingsFolderBtn');
    if (openFolderBtn) {
      if (window.AndroidChzzk) {
        openFolderBtn.title = '저장 위치: 내부저장소/TheChzzk (recordings / captures / clips / backups)';
        const spanEl = openFolderBtn.querySelector('span');
        if (spanEl) spanEl.textContent = '저장 위치 확인';
      } else {
        openFolderBtn.title = '내 기기에서 녹화 폴더 지정 또는 로컬 영상 파일 스캔하기 (웹 전용)';
        const spanEl = openFolderBtn.querySelector('span');
        if (spanEl) spanEl.textContent = '녹화 폴더 지정 / 불러오기';
      }
    }

    if (window.AndroidChzzk && typeof window.AndroidChzzk.hasAllFilesAccess === 'function') {
      const syncApkStorageBanner = () => {
        const container = document.querySelector('#recorder-tab .recorder-container');
        if (!container) return;
        let hasPerm = true;
        try { hasPerm = Boolean(window.AndroidChzzk.hasAllFilesAccess()); } catch (_) { hasPerm = true; }
        let banner = document.getElementById('apkStoragePermBanner');
        if (hasPerm) {
          if (banner) banner.remove();
          return;
        }
        if (!banner) {
          banner = document.createElement('div');
          banner.id = 'apkStoragePermBanner';
          banner.style.cssText = 'display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; margin-bottom: 10px; border-radius: 8px; background: rgba(251, 191, 36, 0.12); border: 1px solid rgba(251, 191, 36, 0.35); color: #fde68a; font-size: 12px; line-height: 1.45;';
          banner.innerHTML = `
            <div style="display: flex; align-items: center; gap: 8px; flex: 1 1 200px; min-width: 0;">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="flex-shrink: 0;"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
              <span><strong>저장소 권한 필요:</strong> 미허용 상태에서는 앱 전용 폴더에 임시 저장됩니다. <code>내부저장소/TheChzzk</code>에 저장하려면 모든 파일 액세스 권한을 허용해 주세요.</span>
            </div>
            <button type="button" id="apkOpenPermBtn" class="btn btn-sm btn-primary" style="white-space: nowrap; flex-shrink: 0;">권한 설정 열기</button>
          `;
          container.insertBefore(banner, container.firstChild);
          const permBtn = document.getElementById('apkOpenPermBtn');
          if (permBtn) {
            permBtn.addEventListener('click', () => {
              try {
                if (typeof window.AndroidChzzk.openAllFilesPermissionSettings === 'function') {
                  window.AndroidChzzk.openAllFilesPermissionSettings();
                }
              } catch (_) {}
            });
          }
        }
      };
      syncApkStorageBanner();
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') syncApkStorageBanner();
      });
      window.addEventListener('focus', syncApkStorageBanner);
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

  // ================= APK 전용: 인앱 업데이트 체크 & 설치 (Batch 3, H-05) =================
  let lastApkUpdateInfo = null;
  let apkUpdateProgressSubscribed = false;

  function renderApkUpdateProgressUi(payload) {
    const statusTextEl = document.getElementById('apkUpdateStatusDesc');
    const progWrap = document.getElementById('apkUpdateProgressWrap');
    const progBar = document.getElementById('apkUpdateProgressBar');
    const installBtn = document.getElementById('apkUpdateInstallBtn');
    const bannerBtn = document.getElementById('apkUpdateBannerInstallBtn');
    if (!payload) return;

    if (payload.status === 'downloading') {
      const pct = Math.max(0, Math.min(100, Number(payload.progress) || 0));
      if (progWrap) progWrap.style.display = 'block';
      if (progBar) progBar.style.width = `${pct}%`;
      if (statusTextEl) statusTextEl.textContent = `APK 업데이트 다운로드 중... (${pct}%)`;
      if (installBtn) { installBtn.disabled = true; installBtn.textContent = `다운로드 중 ${pct}%`; }
      if (bannerBtn) { bannerBtn.disabled = true; bannerBtn.textContent = `${pct}%`; }
    } else if (payload.status === 'ready') {
      if (progWrap) progWrap.style.display = 'block';
      if (progBar) progBar.style.width = '100%';
      if (statusTextEl) statusTextEl.textContent = '다운로드 완료. 시스템 설치 화면을 열었습니다.';
      if (installBtn) { installBtn.disabled = false; installBtn.textContent = '업데이트 설치'; }
      if (bannerBtn) { bannerBtn.disabled = false; bannerBtn.textContent = '업데이트 설치'; }
    } else if (payload.status === 'permission_required') {
      if (progWrap) progWrap.style.display = 'none';
      const msg = payload.error || '알 수 없는 앱 설치 권한을 허용한 뒤 다시 시도해 주세요.';
      if (statusTextEl) statusTextEl.textContent = msg;
      if (window.app) window.app.showToast(msg, 'warning');
      if (installBtn) { installBtn.disabled = false; installBtn.textContent = '업데이트 설치'; }
      if (bannerBtn) { bannerBtn.disabled = false; bannerBtn.textContent = '업데이트 설치'; }
    } else if (payload.status === 'error') {
      if (progWrap) progWrap.style.display = 'none';
      const msg = payload.error || '업데이트 다운로드에 실패했습니다.';
      if (statusTextEl) statusTextEl.textContent = msg;
      if (window.app) window.app.showToast(msg, 'error');
      if (installBtn) { installBtn.disabled = false; installBtn.textContent = '업데이트 설치'; }
      if (bannerBtn) { bannerBtn.disabled = false; bannerBtn.textContent = '업데이트 설치'; }
    }
  }

  function installAndroidAppUpdate(apkUrl) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.downloadAndInstallApkAsync !== 'function') {
      if (window.app) window.app.showToast('이 환경에서는 APK 인앱 설치를 지원하지 않습니다.', 'info');
      return;
    }
    const targetUrl = apkUrl || (lastApkUpdateInfo && lastApkUpdateInfo.apkUrl) || 'https://github.com/BooDLEi/TheChzzk-WEB/releases/latest/download/TheChzzk.apk';
    if (!apkUpdateProgressSubscribed && typeof window.addAndroidEventListener === 'function') {
      apkUpdateProgressSubscribed = true;
      window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'UPDATE_DOWNLOAD_PROGRESS') {
          renderApkUpdateProgressUi(evt.payload);
        }
      });
    }
    const reqId = 'upd_dl_' + Date.now();
    try {
      window.AndroidChzzk.downloadAndInstallApkAsync(reqId, targetUrl);
    } catch (_) {
      if (window.app) window.app.showToast('업데이트 다운로드 시작에 실패했습니다.', 'error');
    }
  }

  function renderHomeApkUpdateBanner(info) {
    const exploreContent = document.getElementById('exploreContent');
    let banner = document.getElementById('apkUpdateBanner');
    if (!info || !info.hasUpdate) {
      if (banner) banner.remove();
      return;
    }
    if (!exploreContent) return;
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'apkUpdateBanner';
      banner.style.cssText = 'display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 10px 12px; margin-bottom: 10px; border-radius: 8px; background: rgba(56, 189, 248, 0.12); border: 1px solid rgba(56, 189, 248, 0.38); color: #e0f2fe; font-size: 12.5px;';
      exploreContent.insertBefore(banner, exploreContent.firstChild);
    }
    const safeCur = sanitizeText(info.currentVersion || '');
    const safeLatest = sanitizeText(info.latestVersion || '');
    banner.innerHTML = `
      <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 180px;">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink: 0;"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
        <span style="line-height: 1.35;"><strong>새 APK 업데이트</strong> v${safeCur} -&gt; v${safeLatest}</span>
      </div>
      <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
        <button type="button" id="apkUpdateBannerInstallBtn" class="btn btn-sm btn-primary" style="white-space: nowrap; display: inline-flex; align-items: center; gap: 4px;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>업데이트 설치</span>
        </button>
        <button type="button" id="apkUpdateBannerCloseBtn" class="btn btn-sm btn-secondary" aria-label="배너 닫기" style="padding: 4px 8px;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    `;
    const installBtn = document.getElementById('apkUpdateBannerInstallBtn');
    if (installBtn) installBtn.addEventListener('click', () => installAndroidAppUpdate(info.apkUrl));
    const closeBtn = document.getElementById('apkUpdateBannerCloseBtn');
    if (closeBtn) closeBtn.addEventListener('click', () => banner.remove());
  }

  function renderSettingsApkUpdateUi(info) {
    const titleEl = document.getElementById('apkUpdateStatusTitle');
    const descEl = document.getElementById('apkUpdateStatusDesc');
    const verBadge = document.getElementById('apkUpdateCurrentBadge');
    const installBtn = document.getElementById('apkUpdateInstallBtn');
    if (!info) return;
    if (verBadge && info.currentVersion) verBadge.textContent = `v${info.currentVersion}`;
    if (!titleEl || !descEl) return;

    if (!info.success) {
      titleEl.textContent = '업데이트 확인 실패';
      descEl.textContent = info.error || '네트워크 상태를 확인한 뒤 다시 시도해 주세요.';
      if (installBtn) installBtn.style.display = 'none';
      return;
    }
    if (info.hasUpdate) {
      titleEl.textContent = `새 버전 v${info.latestVersion} 사용 가능`;
      descEl.textContent = `현재 버전 v${info.currentVersion}${info.cached ? ' (캐시됨)' : ''}. 버튼을 누르면 APK를 다운로드하고 설치 화면을 엽니다.`;
      if (installBtn) {
        installBtn.style.display = 'inline-flex';
        installBtn.onclick = () => installAndroidAppUpdate(info.apkUrl);
      }
    } else {
      titleEl.textContent = '최신 버전입니다';
      descEl.textContent = `현재 버전 v${info.currentVersion} (최신 릴리즈 v${info.latestVersion}${info.cached ? ', 캐시됨' : ''}).`;
      if (installBtn) installBtn.style.display = 'none';
    }
  }

  function checkAndroidAppUpdate(force = false) {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.checkAppUpdateAsync !== 'function') {
      return Promise.resolve({ success: false, hasUpdate: false, unsupported: true });
    }
    const titleEl = document.getElementById('apkUpdateStatusTitle');
    const descEl = document.getElementById('apkUpdateStatusDesc');
    if (force && titleEl && descEl) {
      titleEl.textContent = '업데이트 확인 중...';
      descEl.textContent = 'GitHub Releases에서 최신 APK 버전을 조회하고 있습니다.';
    }
    return new Promise((resolve) => {
      const reqId = 'upd_chk_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      let settled = false;
      const done = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        unsub();
        lastApkUpdateInfo = payload || { success: false, hasUpdate: false };
        renderSettingsApkUpdateUi(lastApkUpdateInfo);
        renderHomeApkUpdateBanner(lastApkUpdateInfo);
        if (force && window.app) {
          if (lastApkUpdateInfo.hasUpdate) {
            window.app.showToast(`새 APK 버전 v${lastApkUpdateInfo.latestVersion}이 있습니다.`, 'info');
          } else if (lastApkUpdateInfo.success) {
            window.app.showToast(`최신 버전(v${lastApkUpdateInfo.currentVersion})을 사용 중입니다.`, 'success');
          } else {
            window.app.showToast(lastApkUpdateInfo.error || '업데이트 확인에 실패했습니다.', 'warning');
          }
        }
        resolve(lastApkUpdateInfo);
      };
      const unsub = window.addAndroidEventListener((evt) => {
        if (evt && evt.type === 'UPDATE_CHECK_DONE' && evt.reqId === reqId) {
          done(evt.payload);
        }
      });
      const timer = setTimeout(() => done({ success: false, hasUpdate: false, error: '업데이트 확인 시간이 초과되었습니다.' }), 15000);
      try {
        window.AndroidChzzk.checkAppUpdateAsync(reqId, Boolean(force));
      } catch (_) {
        done({ success: false, hasUpdate: false, error: '업데이트 브릿지 호출 오류' });
      }
    });
  }

  function injectApkUpdateSettingsCard() {
    if (!window.AndroidChzzk || typeof window.AndroidChzzk.checkAppUpdateAsync !== 'function') return;
    if (document.getElementById('apkUpdateSettingsCard')) return;
    const settingsTab = document.getElementById('settings-tab');
    const progInfoEl = document.getElementById('programInfoDetails');
    const anchor = progInfoEl ? progInfoEl.closest('.panel-section') : (settingsTab ? settingsTab.lastElementChild : null);
    if (!anchor || !anchor.parentElement) return;

    const currentVer = String(MOBILE_RELEASE_META.apkVersionName || '1.7.0').replace(/[&<>"']/g, '');
    const card = document.createElement('div');
    card.id = 'apkUpdateSettingsCard';
    card.className = 'panel-section';
    card.innerHTML = `
      <div class="section-title" style="margin-bottom: 12px; color: #38bdf8; display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px;">
        <div style="display: flex; align-items: center; gap: 8px;">
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>Android 앱 업데이트</span>
        </div>
        <div style="display: flex; align-items: center; gap: 6px; flex-wrap: wrap;">
          <span id="apkUpdateCurrentBadge" style="font-size: 11.5px; font-weight: 800; padding: 3px 9px; border-radius: 999px; background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35);">v${currentVer}</span>
          <button type="button" id="apkManualCheckUpdateBtn" class="btn btn-sm btn-secondary" style="display: inline-flex; align-items: center; gap: 5px;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>
            <span>업데이트 수동 확인</span>
          </button>
        </div>
      </div>
      <div style="background: #121620; border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px 14px; display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;">
        <div style="flex: 1 1 200px; min-width: 0;">
          <div id="apkUpdateStatusTitle" style="font-size: 13.5px; font-weight: 800; color: #fff;">업데이트 확인 대기</div>
          <div id="apkUpdateStatusDesc" style="font-size: 12px; color: var(--text-muted); margin-top: 3px; line-height: 1.45;">[업데이트 수동 확인] 버튼을 눌러 최신 공개 APK 릴리즈를 확인하세요.</div>
          <div id="apkUpdateProgressWrap" style="display: none; margin-top: 8px; width: 100%; height: 6px; border-radius: 999px; background: rgba(255,255,255,0.1); overflow: hidden;">
            <div id="apkUpdateProgressBar" style="width: 0%; height: 100%; background: #38bdf8; transition: width 0.2s ease;"></div>
          </div>
        </div>
        <button type="button" id="apkUpdateInstallBtn" class="btn btn-sm btn-primary" style="display: none; align-items: center; gap: 5px; white-space: nowrap;">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
          <span>업데이트 설치</span>
        </button>
      </div>
    `;
    anchor.parentElement.insertBefore(card, anchor);
    const manualBtn = document.getElementById('apkManualCheckUpdateBtn');
    if (manualBtn) manualBtn.addEventListener('click', () => checkAndroidAppUpdate(true));
    if (lastApkUpdateInfo) renderSettingsApkUpdateUi(lastApkUpdateInfo);
  }

  const ANDROID_PIP_MODE_KEY = 'thechzzk_android_pip_mode';

  function getSavedAndroidPipMode() {
    try {
      return localStorage.getItem(ANDROID_PIP_MODE_KEY) === 'single' ? 'single' : 'multi';
    } catch (_) {
      return 'multi';
    }
  }

  function injectApkPipSettingsCard() {
    if (!window.AndroidChzzk) return;
    if (document.getElementById('apkPipSettingsCard')) return;
    const settingsTab = document.getElementById('settings-tab');
    const updateCard = document.getElementById('apkUpdateSettingsCard');
    const progInfoEl = document.getElementById('programInfoDetails');
    const anchor = updateCard || (progInfoEl ? progInfoEl.closest('.panel-section') : (settingsTab ? settingsTab.lastElementChild : null));
    if (!anchor || !anchor.parentElement) return;

    const currentMode = getSavedAndroidPipMode();
    const card = document.createElement('div');
    card.id = 'apkPipSettingsCard';
    card.className = 'panel-section';
    card.innerHTML = `
      <div class="section-title" style="margin-bottom: 12px; color: #00ffa3; display: flex; align-items: center; gap: 8px;">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#00ffa3" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="2"/><rect x="11" y="11" width="9" height="7" rx="1" fill="#00ffa3" fill-opacity="0.25"/></svg>
        <span>PiP 화면 표시 방식</span>
      </div>
      <div style="background: #121620; border: 1px solid var(--border-color); border-radius: var(--radius-sm); padding: 12px 14px; display: flex; flex-direction: column; gap: 10px;">
        <div class="apk-pip-seg-group" role="group" aria-label="PiP 화면 표시 방식">
          <button type="button" class="apk-pip-seg-btn ${currentMode === 'multi' ? 'active' : ''}" data-pip-mode="multi" aria-pressed="${currentMode === 'multi' ? 'true' : 'false'}">멀티뷰 그대로</button>
          <button type="button" class="apk-pip-seg-btn ${currentMode === 'single' ? 'active' : ''}" data-pip-mode="single" aria-pressed="${currentMode === 'single' ? 'true' : 'false'}">메인 1슬롯만</button>
        </div>
        <div style="font-size: 12px; color: var(--text-muted); line-height: 1.45;">멀티뷰 그대로: 현재 분할 화면 그대로 PiP 표시 / 메인 1슬롯만: 소리 켜진 메인 방송 1개만 확대 표시</div>
      </div>
    `;
    anchor.parentElement.insertBefore(card, anchor);

    const buttons = card.querySelectorAll('.apk-pip-seg-btn');
    buttons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.pipMode === 'single' ? 'single' : 'multi';
        try { localStorage.setItem(ANDROID_PIP_MODE_KEY, mode); } catch (_) {}
        buttons.forEach((b) => {
          const isAct = b.dataset.pipMode === mode;
          b.classList.toggle('active', isAct);
          b.setAttribute('aria-pressed', isAct ? 'true' : 'false');
        });
        if (window.multiview && typeof window.multiview.setAndroidPipMode === 'function') {
          window.multiview.setAndroidPipMode(mode);
        }
        if (window.app && typeof window.app.showToast === 'function') {
          window.app.showToast(
            mode === 'multi'
              ? 'PiP 표시 방식: 멀티뷰 그대로'
              : 'PiP 표시 방식: 메인 1슬롯만',
            'info'
          );
        }
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    setTimeout(() => {
      applyWebOnlyEnhancements();
      injectApkUpdateSettingsCard();
      injectApkPipSettingsCard();
    }, 200);
    if (window.AndroidChzzk && typeof window.AndroidChzzk.checkAppUpdateAsync === 'function') {
      setTimeout(() => { checkAndroidAppUpdate(false); }, 3000);
    }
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
    pickWebRecordingFolder,
    exportUserDataBackup,
    importUserDataBackup,
    listAndroidMediaAsync,
    cutAndroidMp4Async,
    androidFetchEx,
    checkAndroidAppUpdate,
    installAndroidAppUpdate,
    getReleaseMeta: () => ({ ...MOBILE_RELEASE_META })
  };
})();
