/**
 * 더치지직 (The Chzzk) Android APK 전용 YouTube InnerTube 직접 통신 엔진
 * - package_web.py를 통해 정적 웹/APK 번들 index.html에만 주입됩니다 (PC 클라이언트 영향 0%).
 * - window.AndroidChzzk.nativeFetchExAsync 존재 시에만 활성화되며,
 *   파싱 실패·403·429·빈 결과 시 예외 없이 null을 반환해 기존 Invidious/Piped로 즉시 자동 폴백됩니다.
 */
(function() {
  const INNERTUBE_BASE = 'https://www.youtube.com/youtubei/v1';
  const CLIENT_NAME = 'WEB';
  const CLIENT_VERSION = '2.20261201.00.00';
  const CLIENT_NAME_ID = '1';

  const TAB_PARAMS = {
    videos: 'EgZ2aWRlb3PyBgQKAjoA',
    shorts: 'EgZzaG9ydHPyBgUKA5oBAA%3D%3D',
    live: 'EgdzdHJlYW1z8gYECgJ6AA%3D%3D'
  };

  function isAvailable() {
    return Boolean(window.AndroidChzzk && typeof window.AndroidChzzk.nativeFetchExAsync === 'function');
  }

  function buildContext() {
    return {
      client: {
        clientName: CLIENT_NAME,
        clientVersion: CLIENT_VERSION,
        hl: 'ko',
        gl: 'KR',
        utcOffsetMinutes: 540
      }
    };
  }

  function cleanId(id) {
    return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '');
  }

  function readText(obj) {
    if (!obj) return '';
    if (typeof obj === 'string') return obj;
    if (typeof obj.simpleText === 'string') return obj.simpleText;
    if (typeof obj.content === 'string') return obj.content;
    if (Array.isArray(obj.runs)) {
      return obj.runs.map(r => (r && typeof r.text === 'string' ? r.text : '')).join('');
    }
    return '';
  }

  function parseDurationToSeconds(durText) {
    if (!durText) return 0;
    const parts = String(durText).trim().split(':').map(n => parseInt(n, 10));
    if (parts.some(n => isNaN(n))) return 0;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 1) return parts[0];
    return 0;
  }

  function normalizeThumb(raw) {
    if (!raw || typeof raw !== 'string') return '';
    const u = raw.trim();
    if (!u) return '';
    if (u.startsWith('//')) return 'https:' + u;
    if (u.startsWith('http://')) return 'https://' + u.slice(7);
    if (u.startsWith('https://')) return u;
    return '';
  }

  function pickBestThumb(thumbnails) {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return '';
    const valid = thumbnails.filter(t => t && typeof t.url === 'string');
    if (valid.length === 0) return '';
    const preferred = valid.find(t => (t.width || 0) >= 88 && (t.width || 0) <= 240) || valid[valid.length - 1];
    return normalizeThumb(preferred.url);
  }

  function walkObjects(root, visitor, maxNodes = 6000) {
    if (!root || typeof root !== 'object') return;
    const stack = [root];
    let visited = 0;
    while (stack.length > 0 && visited < maxNodes) {
      const node = stack.pop();
      if (!node || typeof node !== 'object') continue;
      visited++;
      visitor(node);
      if (Array.isArray(node)) {
        for (let i = node.length - 1; i >= 0; i--) {
          if (node[i] && typeof node[i] === 'object') stack.push(node[i]);
        }
      } else {
        const keys = Object.keys(node);
        for (let i = keys.length - 1; i >= 0; i--) {
          const val = node[keys[i]];
          if (val && typeof val === 'object') stack.push(val);
        }
      }
    }
  }

  function callNativeFetchEx(url, options) {
    if (window.webBackendPolyfill && typeof window.webBackendPolyfill.androidFetchEx === 'function') {
      return window.webBackendPolyfill.androidFetchEx(url, options);
    }
    if (!isAvailable()) return Promise.resolve({ success: false, status: 0, body: '' });
    return new Promise((resolve) => {
      const reqId = 'it_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let settled = false;
      const done = (payload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (typeof unsub === 'function') unsub();
        resolve(payload || { success: false, status: 0, body: '' });
      };
      const unsub = (typeof window.addAndroidEventListener === 'function')
        ? window.addAndroidEventListener((evt) => {
            if (evt && evt.type === 'NETWORK_RESPONSE' && evt.reqId === reqId) done(evt.payload);
          })
        : null;
      const timer = setTimeout(() => done({ success: false, status: 0, body: '', error: 'timeout' }), (options && options.timeoutMs) || 10000);
      try {
        window.AndroidChzzk.nativeFetchExAsync(reqId, JSON.stringify({
          url,
          method: (options && options.method) || 'POST',
          headers: (options && options.headers) || {},
          body: (options && options.body) || null,
          timeoutMs: (options && options.timeoutMs) || 10000
        }));
      } catch (_) {
        done({ success: false, status: 0, body: '' });
      }
    });
  }

  async function postInnerTube(endpoint, bodyObj, timeoutMs = 10000) {
    if (!isAvailable()) return null;
    try {
      const url = `${INNERTUBE_BASE}/${endpoint}?prettyPrint=false`;
      const payload = Object.assign({ context: buildContext() }, bodyObj || {});
      const resp = await callNativeFetchEx(url, {
        method: 'POST',
        timeoutMs,
        headers: {
          'Content-Type': 'application/json',
          'Origin': 'https://www.youtube.com',
          'Referer': 'https://www.youtube.com/',
          'Accept-Language': 'ko-KR,ko;q=0.9',
          'X-YouTube-Client-Name': CLIENT_NAME_ID,
          'X-YouTube-Client-Version': CLIENT_VERSION
        },
        body: JSON.stringify(payload)
      });
      if (!resp || !resp.success || resp.status < 200 || resp.status >= 300 || !resp.body) {
        return null;
      }
      if (resp.status === 403 || resp.status === 429) return null;
      const parsed = JSON.parse(resp.body);
      return (parsed && typeof parsed === 'object') ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function makeVideoItem({ videoId, title, channelName, channelId, channelAvatar, duration, lengthSeconds, viewCount, publishedTime, isLive }) {
    const vid = cleanId(videoId);
    if (!vid || vid.length !== 11) return null;
    const officialThumb = `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
    const cid = cleanId(channelId);
    const avatar = normalizeThumb(channelAvatar);
    return {
      videoId: vid,
      id: vid,
      title: String(title || '').trim(),
      channelName: String(channelName || 'YouTube').trim(),
      channelTitle: String(channelName || 'YouTube').trim(),
      channelId: cid,
      channelUrl: cid ? `/channel/${cid}` : '',
      channelThumbnail: avatar,
      channelImageUrl: avatar,
      thumbnail: officialThumb,
      thumbnails: [{ url: officialThumb }],
      duration: duration || '',
      lengthSeconds: Number(lengthSeconds) || parseDurationToSeconds(duration),
      viewCount: String(viewCount || '').trim(),
      publishedTime: String(publishedTime || '').trim(),
      isLive: Boolean(isLive)
    };
  }

  function parseVideoRenderer(vr, fallbackCh = null) {
    if (!vr || !vr.videoId) return null;
    const ownerRuns = vr.ownerText?.runs || vr.longBylineText?.runs || vr.shortBylineText?.runs || [];
    const owner = ownerRuns[0] || {};
    const cid = owner.navigationEndpoint?.browseEndpoint?.browseId || (fallbackCh && fallbackCh.channelId) || '';
    const chName = owner.text || (fallbackCh && fallbackCh.channelName) || 'YouTube';
    const chAvatar = pickBestThumb(vr.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails)
      || (fallbackCh && fallbackCh.avatar)
      || '';
    const durText = readText(vr.lengthText);
    const isLive = Boolean(
      (vr.badges || []).some(b => String(b?.metadataBadgeRenderer?.style || '').includes('LIVE')) ||
      (vr.thumbnailOverlays || []).some(o => o?.thumbnailOverlayTimeStatusRenderer?.style === 'LIVE')
    );
    return makeVideoItem({
      videoId: vr.videoId,
      title: readText(vr.title),
      channelName: chName,
      channelId: cid,
      channelAvatar: chAvatar,
      duration: isLive ? '' : durText,
      lengthSeconds: isLive ? 0 : parseDurationToSeconds(durText),
      viewCount: readText(vr.viewCountText) || readText(vr.shortViewCountText),
      publishedTime: readText(vr.publishedTimeText),
      isLive
    });
  }

  function parseShortsLikeNode(node, fallbackCh = null) {
    if (node.reelItemRenderer && node.reelItemRenderer.videoId) {
      const r = node.reelItemRenderer;
      const ownerRuns = r.ownerText?.runs || r.shortBylineText?.runs || r.longBylineText?.runs || [];
      const owner = ownerRuns[0] || {};
      const chId = cleanId(
        owner.navigationEndpoint?.browseEndpoint?.browseId
        || r.navigationEndpoint?.reelWatchEndpoint?.overlay?.reelPlayerOverlayRenderer?.reelPlayerHeaderSupportedRenderers?.reelPlayerHeaderRenderer?.channelNavigationEndpoint?.browseEndpoint?.browseId
        || (fallbackCh && fallbackCh.channelId)
        || ''
      );
      const chName = String(owner.text || (fallbackCh && fallbackCh.channelName) || '').trim() || 'YouTube';
      const chAvatar = pickBestThumb(r.channelThumbnail?.thumbnails) || (fallbackCh && fallbackCh.avatar) || '';
      return makeVideoItem({
        videoId: r.videoId,
        title: readText(r.headline),
        channelName: chName,
        channelId: chId,
        channelAvatar: chAvatar,
        duration: '0:59',
        lengthSeconds: 59,
        viewCount: readText(r.viewCountText)
      });
    }
    if (node.shortsLockupViewModel) {
      const vm = node.shortsLockupViewModel;
      const vid = vm.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId
        || vm.entityId?.replace?.('shorts-shelf-item-', '')
        || '';
      const title = vm.overlayMetadata?.primaryText?.content || vm.accessibilityText || '';
      const views = vm.overlayMetadata?.secondaryText?.content || '';
      const bylineNode = vm.overlayMetadata?.byline || vm.bylineText || null;
      const chName = String(readText(bylineNode) || (fallbackCh && fallbackCh.channelName) || '').trim() || 'YouTube';
      const chId = cleanId(
        vm.onTap?.innertubeCommand?.browseEndpoint?.browseId
        || (fallbackCh && fallbackCh.channelId)
        || ''
      );
      return makeVideoItem({
        videoId: vid,
        title,
        channelName: chName,
        channelId: chId,
        channelAvatar: (fallbackCh && fallbackCh.avatar) || '',
        duration: '0:59',
        lengthSeconds: 59,
        viewCount: views
      });
    }
    return null;
  }

  function parseLockupVideo(lockup, fallbackCh = null) {
    if (!lockup || typeof lockup !== 'object') return null;
    if (lockup.contentType && lockup.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;
    const vid = lockup?.contentId
      || lockup?.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId
      || '';
    if (!vid || typeof vid !== 'string' || vid.length !== 11 || !/^[a-zA-Z0-9_-]{11}$/.test(vid)) return null;
    const meta = lockup.metadata?.lockupMetadataViewModel;
    const title = meta?.title?.content || lockup.accessibilityText || '';
    const rows = meta?.metadata?.contentMetadataViewModel?.metadataRows || [];
    const chPart = rows[0]?.metadataParts?.[0];
    const chName = chPart?.text?.content || (fallbackCh && fallbackCh.channelName) || 'YouTube';
    const viewCount = rows[1]?.metadataParts?.[0]?.text?.content || '';
    const publishedTime = rows[1]?.metadataParts?.[1]?.text?.content || '';
    const chAvatar = pickBestThumb(meta?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources)
      || (fallbackCh && fallbackCh.avatar)
      || '';
    const badges = lockup?.contentImage?.thumbnailViewModel?.overlays || [];
    let durText = '';
    walkObjects(badges, (o) => {
      if (!durText && o.thumbnailBadgeViewModel?.text) durText = o.thumbnailBadgeViewModel.text;
    }, 80);
    return makeVideoItem({
      videoId: vid,
      title,
      channelName: chName,
      channelId: (fallbackCh && fallbackCh.channelId) || '',
      channelAvatar: chAvatar,
      duration: durText,
      lengthSeconds: parseDurationToSeconds(durText),
      viewCount,
      publishedTime
    });
  }

  function extractContinuationToken(root) {
    let token = null;
    walkObjects(root, (node) => {
      if (token) return;
      const t = node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (typeof t === 'string' && t.length > 8) token = t;
    }, 3000);
    return token;
  }

  function dedupeVideos(list) {
    const seen = new Set();
    const out = [];
    for (const v of list) {
      if (!v || !v.videoId || seen.has(v.videoId)) continue;
      seen.add(v.videoId);
      out.push(v);
    }
    return out;
  }

  async function search(query, opts = {}) {
    try {
      const q = String(query || '').trim();
      const body = opts.continuation
        ? { continuation: String(opts.continuation) }
        : { query: q, params: opts.shortsOnly ? 'EgIYAQ%3D%3D' : undefined };
      const data = await postInnerTube('search', body);
      if (!data) return null;

      const videos = [];
      const channels = [];
      const seenCh = new Set();

      walkObjects(data.contents || data.onResponseReceivedCommands || data, (node) => {
        if (node.videoRenderer) {
          const v = parseVideoRenderer(node.videoRenderer);
          if (v) videos.push(v);
        } else if (node.shortsLockupViewModel || node.reelItemRenderer) {
          const s = parseShortsLikeNode(node);
          if (s) videos.push(s);
        } else if (node.channelRenderer && node.channelRenderer.channelId) {
          const cr = node.channelRenderer;
          const cid = cleanId(cr.channelId);
          if (cid && !seenCh.has(cid)) {
            seenCh.add(cid);
            channels.push({
              channelId: cid,
              channelName: readText(cr.title),
              thumbnail: pickBestThumb(cr.thumbnail?.thumbnails) || './static/img/favicon.png',
              subscriberCount: readText(cr.subscriberCountText) || readText(cr.videoCountText)
            });
          }
        }
      });

      const uniqVideos = dedupeVideos(videos);
      if (uniqVideos.length === 0 && channels.length === 0) return null;
      return {
        videos: uniqVideos,
        channels,
        continuation: extractContinuationToken(data)
      };
    } catch (_) {
      return null;
    }
  }

  async function getRecommendations(keywords) {
    try {
      const data = await postInnerTube('browse', { browseId: 'FEwhat_to_watch' });
      const videos = [];
      if (data) {
        walkObjects(data.contents || data, (node) => {
          if (node.videoRenderer) {
            const v = parseVideoRenderer(node.videoRenderer);
            if (v) videos.push(v);
          } else if (node.richItemRenderer?.content?.videoRenderer) {
            const v = parseVideoRenderer(node.richItemRenderer.content.videoRenderer);
            if (v) videos.push(v);
          } else if (node.lockupViewModel) {
            const v = parseLockupVideo(node.lockupViewModel);
            if (v) videos.push(v);
          }
        });
      }
      const uniq = dedupeVideos(videos);
      if (uniq.length > 0) return { videos: uniq };

      // Unauthenticated FEwhat_to_watch is often empty -> try keyword search directly via InnerTube
      const pool = Array.isArray(keywords) && keywords.length > 0 ? keywords : ['치지직', '게임'];
      const pick = pool[Math.floor(Math.random() * pool.length)] || '치지직';
      const searched = await search(pick);
      if (searched && searched.videos.length > 0) {
        return { videos: searched.videos };
      }
      return null;
    } catch (_) {
      return null;
    }
  }

  async function getChannel(channelId, opts = {}) {
    try {
      const cid = cleanId(channelId);
      if (!cid) return null;
      const tabKey = opts.tab || 'videos';
      const body = { browseId: cid };
      if (TAB_PARAMS[tabKey]) body.params = TAB_PARAMS[tabKey];
      const data = await postInnerTube('browse', body);
      if (!data) return null;

      const meta = data.metadata?.channelMetadataRenderer || {};
      const header = data.header?.c4TabbedHeaderRenderer || data.header?.pageHeaderRenderer || {};
      const channelName = String(meta.title || readText(header.title) || header?.content?.pageHeaderViewModel?.title?.dynamicTextViewModel?.text?.content || '').trim();
      const avatar = pickBestThumb(meta.avatar?.thumbnails)
        || pickBestThumb(header.avatar?.thumbnails)
        || pickBestThumb(header?.content?.pageHeaderViewModel?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources)
        || '';
      const subscriberCount = readText(header.subscriberCountText) || '';
      const chInfo = { channelId: cid, channelName, avatar };

      const videos = [];
      walkObjects(data.contents || data, (node) => {
        if (node.videoRenderer) {
          const v = parseVideoRenderer(node.videoRenderer, chInfo);
          if (v) videos.push(v);
        } else if (node.shortsLockupViewModel || node.reelItemRenderer) {
          const s = parseShortsLikeNode(node, chInfo);
          if (s) videos.push(s);
        } else if (node.lockupViewModel) {
          const v = parseLockupVideo(node.lockupViewModel, chInfo);
          if (v) videos.push(v);
        }
      });

      const uniq = dedupeVideos(videos);
      if (!channelName && uniq.length === 0) return null;
      return {
        channelId: cid,
        channelName,
        avatar: avatar || './static/img/favicon.png',
        subscriberCount,
        videos: uniq
      };
    } catch (_) {
      return null;
    }
  }

  async function getShorts(opts = {}) {
    try {
      const cid = cleanId(opts.channelId || '');
      if (cid) {
        const ch = await getChannel(cid, { tab: 'shorts' });
        if (!ch || !ch.videos || ch.videos.length === 0) return null;
        return { shorts: ch.videos.filter(v => !v.lengthSeconds || v.lengthSeconds <= 90) };
      }
      const kw = String(opts.keyword || '치지직').trim();
      const q = kw.toLowerCase().includes('shorts') ? kw : `${kw} shorts`;
      const sr = await search(q, { shortsOnly: true });
      if (!sr || !sr.videos || sr.videos.length === 0) return null;
      const filtered = sr.videos.filter(v => v.lengthSeconds > 0 && v.lengthSeconds <= 90);
      if (filtered.length === 0) return null;
      return { shorts: filtered };
    } catch (_) {
      return null;
    }
  }

  function extractCommentsFromData(data) {
    const comments = [];
    const seen = new Set();

    // 1. Modern entityBatchUpdate commentEntityPayload
    const mutations = data?.frameworkUpdates?.entityBatchUpdate?.mutations || [];
    for (const m of mutations) {
      const p = m?.payload?.commentEntityPayload;
      if (!p || !p.properties?.commentId) continue;
      const id = String(p.properties.commentId);
      if (seen.has(id)) continue;
      seen.add(id);
      comments.push({
        id,
        author: String(p.author?.displayName || '익명').trim(),
        avatar: normalizeThumb(p.author?.avatarThumbnailUrl) || './static/img/favicon.png',
        published: String(p.properties?.publishedTime || '').trim(),
        content: String(p.properties?.content?.content || '').trim(),
        likeCount: String(p.toolbar?.likeCountNotliked || p.toolbar?.likeCountA11y || '').replace(/[^0-9.,KM만천억]/gi, ''),
        replyToken: '',
        replyCount: parseInt(String(p.toolbar?.replyCount || '0').replace(/[^0-9]/g, ''), 10) || 0,
        replyLabel: p.toolbar?.replyCount ? `답글 ${p.toolbar.replyCount}개` : '답글'
      });
    }

    // 2. Legacy commentRenderer fallback
    if (comments.length === 0) {
      walkObjects(data, (node) => {
        const cr = node.commentRenderer;
        if (!cr || !cr.commentId || seen.has(cr.commentId)) return;
        seen.add(cr.commentId);
        comments.push({
          id: String(cr.commentId),
          author: readText(cr.authorText) || '익명',
          avatar: pickBestThumb(cr.authorThumbnail?.thumbnails) || './static/img/favicon.png',
          published: readText(cr.publishedTimeText),
          content: readText(cr.contentText),
          likeCount: readText(cr.voteCount),
          replyToken: '',
          replyCount: Number(cr.replyCount) || 0,
          replyLabel: cr.replyCount ? `답글 ${cr.replyCount}개` : '답글'
        });
      }, 4500);
    }

    let continuationToken = null;
    walkObjects(data?.onResponseReceivedEndpoints || data, (node) => {
      if (continuationToken) return;
      const t = node.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
      if (typeof t === 'string' && t.length > 10) continuationToken = t;
    }, 2500);

    return { comments, continuationToken };
  }

  async function getNext(videoId, opts = {}) {
    try {
      const vid = cleanId(videoId);
      if (!vid) return null;

      const body = opts.continuation
        ? { continuation: String(opts.continuation) }
        : { videoId: vid };
      const data = await postInnerTube('next', body);
      if (!data) return null;

      const related = [];
      let videoInfo = {};
      let commentCont = null;

      if (!opts.continuation) {
        const twoCol = data?.contents?.twoColumnWatchNextResults;
        const primaryContents = twoCol?.results?.results?.contents;
        const secondaryResults = twoCol?.secondaryResults?.secondaryResults?.results;

        const collectRelatedNode = (node) => {
          if (node.compactVideoRenderer && node.compactVideoRenderer.videoId) {
            const cv = node.compactVideoRenderer;
            const v = makeVideoItem({
              videoId: cv.videoId,
              title: readText(cv.title),
              channelName: readText(cv.longBylineText) || readText(cv.shortBylineText) || 'YouTube',
              channelId: (cv.longBylineText?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId) || '',
              channelAvatar: pickBestThumb(cv.channelThumbnail?.thumbnails),
              duration: readText(cv.lengthText),
              lengthSeconds: parseDurationToSeconds(readText(cv.lengthText)),
              viewCount: readText(cv.viewCountText) || readText(cv.shortViewCountText),
              publishedTime: readText(cv.publishedTimeText)
            });
            if (v && v.videoId !== vid) related.push(v);
          } else if (node.lockupViewModel) {
            const v = parseLockupVideo(node.lockupViewModel);
            if (v && v.videoId !== vid) related.push(v);
          } else if (node.videoRenderer && node.videoRenderer.videoId) {
            const v = parseVideoRenderer(node.videoRenderer);
            if (v && v.videoId !== vid) related.push(v);
          }
        };

        const collectInfoNode = (node) => {
          if (node.videoPrimaryInfoRenderer && !videoInfo.title) {
            const pi = node.videoPrimaryInfoRenderer;
            videoInfo.title = readText(pi.title);
            videoInfo.viewCount = readText(pi.viewCount?.videoViewCountRenderer?.viewCount);
            videoInfo.dateText = readText(pi.dateText);
          } else if (node.videoSecondaryInfoRenderer) {
            const si = node.videoSecondaryInfoRenderer;
            if (!videoInfo.description) {
              videoInfo.description = readText(si.attributedDescription) || readText(si.description);
            }
            const owner = si.owner?.videoOwnerRenderer;
            if (owner) {
              if (!videoInfo.channelName) videoInfo.channelName = readText(owner.title);
              if (!videoInfo.channelId) {
                videoInfo.channelId = cleanId(
                  owner.navigationEndpoint?.browseEndpoint?.browseId
                  || owner.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId
                  || ''
                );
              }
              if (!videoInfo.channelAvatar) {
                videoInfo.channelAvatar = pickBestThumb(owner.thumbnail?.thumbnails);
              }
            }
          } else if (!commentCont && node.itemSectionRenderer?.sectionIdentifier === 'comment-item-section') {
            const token = node.itemSectionRenderer?.contents?.[0]?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
            if (typeof token === 'string' && token.length > 10) commentCont = token;
          }
        };

        // Direct walk avoids maxNodes truncation on large /next payloads
        if (Array.isArray(secondaryResults) && secondaryResults.length > 0) {
          walkObjects(secondaryResults, collectRelatedNode, 6000);
        }
        if (Array.isArray(primaryContents) && primaryContents.length > 0) {
          walkObjects(primaryContents, collectInfoNode, 4000);
        }
        if (related.length === 0 || (!videoInfo.title && !commentCont)) {
          walkObjects(data, (node) => {
            if (related.length < 30) collectRelatedNode(node);
            collectInfoNode(node);
          }, 8000);
        }
      }

      let comments = [];
      let nextCont = null;
      if (opts.continuation) {
        const parsed = extractCommentsFromData(data);
        comments = parsed.comments;
        nextCont = parsed.continuationToken;
      } else if (opts.includeComments && commentCont) {
        const cData = await postInnerTube('next', { continuation: commentCont });
        if (cData) {
          const parsed = extractCommentsFromData(cData);
          comments = parsed.comments;
          nextCont = parsed.continuationToken;
        }
      }

      const uniqRelated = dedupeVideos(related);
      if (!opts.includeComments && !opts.continuation && uniqRelated.length === 0) return null;
      if ((opts.includeComments || opts.continuation) && comments.length === 0 && uniqRelated.length === 0) return null;

      return {
        related: uniqRelated,
        videoInfo,
        comments,
        continuationToken: nextCont
      };
    } catch (_) {
      return null;
    }
  }

  const videoMetaCache = new Map();

  async function getVideoMeta(videoId) {
    try {
      const vid = cleanId(videoId);
      if (!vid) return null;
      if (videoMetaCache.has(vid)) {
        return videoMetaCache.get(vid);
      }
      const data = await postInnerTube('next', { videoId: vid });
      if (!data) return null;
      const videoInfo = {};
      const primaryContents = data?.contents?.twoColumnWatchNextResults?.results?.results?.contents;
      const collect = (node) => {
        if (node.videoPrimaryInfoRenderer && !videoInfo.title) {
          const pi = node.videoPrimaryInfoRenderer;
          videoInfo.title = readText(pi.title);
          videoInfo.viewCount = readText(pi.viewCount?.videoViewCountRenderer?.viewCount);
          videoInfo.dateText = readText(pi.dateText);
        } else if (node.videoSecondaryInfoRenderer) {
          const si = node.videoSecondaryInfoRenderer;
          if (!videoInfo.description) {
            videoInfo.description = readText(si.attributedDescription) || readText(si.description);
          }
          const owner = si.owner?.videoOwnerRenderer;
          if (owner) {
            if (!videoInfo.channelName) videoInfo.channelName = readText(owner.title);
            if (!videoInfo.channelId) {
              videoInfo.channelId = cleanId(
                owner.navigationEndpoint?.browseEndpoint?.browseId
                || owner.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId
                || ''
              );
            }
            if (!videoInfo.channelAvatar) {
              videoInfo.channelAvatar = pickBestThumb(owner.thumbnail?.thumbnails);
            }
          }
        }
      };
      if (Array.isArray(primaryContents) && primaryContents.length > 0) {
        walkObjects(primaryContents, collect, 4000);
      }
      if (!videoInfo.channelName || !videoInfo.title) {
        walkObjects(data, collect, 6000);
      }
      if (!videoInfo.title && !videoInfo.channelName && !videoInfo.channelId) return null;
      const meta = {
        videoId: vid,
        title: String(videoInfo.title || '').trim(),
        channelName: String(videoInfo.channelName || '').trim(),
        channelId: String(videoInfo.channelId || '').trim(),
        channelAvatar: normalizeThumb(videoInfo.channelAvatar || ''),
        viewCount: String(videoInfo.viewCount || '').trim(),
        dateText: String(videoInfo.dateText || '').trim(),
        description: String(videoInfo.description || '').trim()
      };
      videoMetaCache.set(vid, meta);
      return meta;
    } catch (_) {
      return null;
    }
  }

  window.YtInnerTube = {
    isAvailable,
    search,
    getRecommendations,
    getChannel,
    getShorts,
    getNext,
    getVideoMeta
  };
})();
