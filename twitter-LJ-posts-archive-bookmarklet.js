javascript:(async () => {
  const HANDLE = '@ljupc0';
  const SCROLL_DELAY_MS = 1200;
  const MAX_SCROLL_LOOPS = 400;
  const MAX_IDLE_LOOPS = 40;
  const EXPAND_SETTLE_TIMEOUT_MS = 1800;
  const EXPAND_SETTLE_POLL_MS = 60;
  const BANNED_IDS = new Set([
    /* Known stray post to ignore (Zhihu Frontier) */
    '1987125624599970218',
  ]);

  const STOP_ID = (prompt('Enter STOP tweet ID (already archived):') || '').trim();
  if (STOP_ID && !/^\d+$/.test(STOP_ID)) {
    alert('Invalid STOP ID. Use digits only.');
    return;
  }

  /* Global stop flag so you can halt from console or Escape key. */
  const STOP_FLAG = '__lj_backup_stop__';
  window[STOP_FLAG] = false;
  const requestStop = () => {
    window[STOP_FLAG] = true;
    setStatus('Stop requested...');
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const ensureAt = (h) => (h.startsWith('@') ? h : '@' + h);

  // Correct nested tweet detection: quoted/embedded tweets are usually an <article> inside another <article>
  const isNestedTweet = (article) => !!article?.parentElement?.closest('article');

  /* Minimal status badge in the corner + console logging so you can see progress. */
  const statusEl = (() => {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'fixed',
      bottom: '12px',
      left: '12px',
      padding: '6px 8px',
      background: 'rgba(0,0,0,0.65)',
      color: '#fff',
      fontSize: '11px',
      fontFamily: 'system-ui, -apple-system, sans-serif',
      zIndex: 999999,
      borderRadius: '6px',
      pointerEvents: 'auto',
      whiteSpace: 'nowrap',
      cursor: 'pointer',
    });
    el.textContent = 'Starting backup...';
    document.body.appendChild(el);
    return el;
  })();
  const setStatus = (msg) => {
    if (statusEl) statusEl.textContent = msg;
    console.debug('[LJ backup]', msg);
  };

  /* Live buffer + copy button so progress can be recovered mid-run. */
  const liveBuffer = document.createElement('textarea');
  Object.assign(liveBuffer.style, {
    position: 'fixed',
    bottom: '48px',
    left: '12px',
    width: '260px',
    height: '120px',
    opacity: 0.05,
    zIndex: 999999,
    background: '#fff',
    color: '#000',
    padding: '4px',
    border: '1px solid #ccc',
    fontFamily: 'monospace',
    fontSize: '11px',
    resize: 'vertical',
  });
  liveBuffer.setAttribute(
    'title',
    'Live backup buffer (auto-updated). Click "Copy" to copy without selecting.'
  );
  document.body.appendChild(liveBuffer);

  const copyBtn = document.createElement('button');
  copyBtn.textContent = 'Copy';
  Object.assign(copyBtn.style, {
    position: 'fixed',
    bottom: '12px',
    left: '12px',
    padding: '4px 8px',
    zIndex: 1000000,
    background: '#1d9bf0',
    color: '#fff',
    border: 'none',
    borderRadius: '6px',
    fontSize: '11px',
    cursor: 'pointer',
  });
  document.body.appendChild(copyBtn);

  let liveOutput = '';
  const updateLiveBuffer = () => {
    liveBuffer.value = liveOutput;
  };
  const appendLive = async (block) => {
    if (!block || !block.trim()) return;
    liveOutput = liveOutput ? `${liveOutput}\n\n${block}` : block;
    updateLiveBuffer();
    try {
      await navigator.clipboard.writeText(liveOutput);
    } catch {
      /* clipboard may require gesture; ignore */
    }
  };
  copyBtn.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(liveOutput);
      setStatus('Copied live buffer.');
    } catch {
      liveBuffer.focus();
      liveBuffer.select();
      setStatus('Select/copy live buffer manually.');
    }
  });

  const formatTime = (isoString) => {
    if (!isoString) return '';
    const date = new Date(isoString);
    const timePart = date.toLocaleString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const datePart = date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    return `${timePart} · ${datePart}`;
  };

  /* X search now interleaves reposts in from: results. The repost banner
     ("You reposted") often lives in the cell wrapper ABOVE the article, not
     inside it — so scan the article plus its enclosing cell (up to
     cellInnerDiv). Do not scan past scopes that hold a second top-level
     article: a neighbouring cell's banner must not flag this tweet. */
  const isRepost = (article) => {
    const REPOST_TEXT_RE = /repost|retweet/i;
    const articlesInside = article.querySelectorAll('article').length;
    const scopes = [article];
    let node = article.parentElement;
    for (let hops = 0; node && hops < 5; hops++) {
      if (node.querySelectorAll('article').length > articlesInside + 1) break;
      scopes.push(node);
      if (node.getAttribute && node.getAttribute('data-testid') === 'cellInnerDiv') break;
      node = node.parentElement;
    }
    for (const scope of scopes) {
      const contexts = Array.from(scope.querySelectorAll('[data-testid="socialContext"]'));
      for (const ctx of contexts) {
        const text = [
          ctx.getAttribute('aria-label'),
          ctx.getAttribute('title'),
          ctx.innerText || ctx.textContent || '',
        ]
          .filter(Boolean)
          .join(' ');
        if (REPOST_TEXT_RE.test(text)) return true;
      }
    }
    return false;
  };

  const normalizeUrl = (value) => {
    if (!value) return '';
    const trimmed = String(value).trim();
    const lowerTrimmed = trimmed.toLowerCase();
    if (!lowerTrimmed.startsWith('http://') && !lowerTrimmed.startsWith('https://')) return '';
    try {
      const url = new URL(trimmed);
      const normalized =
        /^(x|twitter)\.com$/i.test(url.hostname)
          ? `${url.origin}${url.pathname}`.replace('twitter.com', 'x.com')
          : `${url.origin}${url.pathname}${url.search}`;
      return normalized.replace(/\/$/, (match) => {
        return url.pathname === '/' ? match : '';
      });
    } catch {
      return trimmed;
    }
  };

  const looksLikeUrlText = (value) => {
    if (!value) return false;
    const trimmed = value.trim();
    const lowerTrimmed = trimmed.toLowerCase();
    return (
      lowerTrimmed.startsWith('http://') ||
      lowerTrimmed.startsWith('https://') ||
      lowerTrimmed.startsWith('www.') ||
      /^[a-z0-9.-]+\.[a-z]{2,}(?:\/|$)/i.test(trimmed)
    );
  };

  const isMentionText = (value) => /^[@＠][A-Za-z0-9_]{1,15}$/.test((value || '').trim());

  /* X now renders many links as anchorless rich-text spans (not <a href>):
     the quote card itself is a div[role=link] with no href, and links inside
     a quoted tweet are plain spans whose visible URL is split across
     aria-hidden chunks.  The React fiber still carries the real target in
     memoizedProps (link.pathname for the quote card, part.expandedUrl /
     hoverLabel.label for text links), so read that when available and keep
     the DOM fallbacks for older markup and the jsdom tests. */
  const canonicalStatusUrl = (value) => {
    if (!value) return '';
    try {
      const url = new URL(String(value).trim(), location.href);
      if (!/^(x|twitter)\.com$/i.test(url.hostname)) return '';
      const withHandle = url.pathname.match(/^\/([^/]+)\/status\/(\d+)(?:\/|$)/);
      if (withHandle) {
        return `https://x.com/${withHandle[1]}/status/${withHandle[2]}`;
      }
      const bare = url.pathname.match(/\/status\/(\d+)(?:\/|$)/);
      if (bare) return `https://x.com/i/status/${bare[1]}`;
    } catch {
      /* ignore malformed URL */
    }
    return '';
  };

  const getReactFibers = (el) => {
    const fibers = [];
    if (!el) return fibers;
    try {
      for (const key of Object.keys(el)) {
        if (
          (key.startsWith('__reactFiber$') || key.startsWith('__reactInternalInstance$')) &&
          el[key]
        ) {
          fibers.push(el[key]);
        }
      }
    } catch {
      /* ignore */
    }
    return fibers;
  };

  const walkReactProps = (el, visitor, maxHops = 24) => {
    for (const start of getReactFibers(el)) {
      let fiber = start;
      for (let hops = 0; fiber && hops < maxHops; hops++) {
        const props = fiber.memoizedProps;
        if (props && typeof props === 'object') {
          const found = visitor(props);
          if (found) return found;
        }
        fiber = fiber.return;
      }
    }
    return null;
  };

  const findReactExpandedUrl = (el) =>
    walkReactProps(el, (props) => {
      const part = props.part;
      if (part && typeof part === 'object' && typeof part.expandedUrl === 'string') {
        const url = normalizeUrl(part.expandedUrl);
        if (url) return url;
      }
      const hover = props.hoverLabel;
      if (hover && typeof hover === 'object' && typeof hover.label === 'string') {
        const url = normalizeUrl(hover.label);
        if (url) return url;
      }
      return null;
    });

  const findReactLinkPath = (el) =>
    walkReactProps(
      el,
      (props) => {
        const link = props.link;
        if (!link) return null;
        const raw = typeof link === 'string' ? link : link.pathname || link.href || '';
        return canonicalStatusUrl(raw);
      },
      12
    );

  const findReactQuotedPermalink = (el) =>
    walkReactProps(el, (props) => {
      const permalink = props.quoted_status_permalink;
      if (permalink && typeof permalink === 'object' && typeof permalink.expanded === 'string') {
        const url = canonicalStatusUrl(permalink.expanded);
        if (url) return url;
      }
      const quoting = props.quotingTweet || props.tweet;
      if (quoting && typeof quoting === 'object') {
        const qp = quoting.quoted_status_permalink;
        if (qp && typeof qp === 'object' && typeof qp.expanded === 'string') {
          const url = canonicalStatusUrl(qp.expanded);
          if (url) return url;
        }
      }
      return null;
    });

  const pickAnchorText = (anchor) => {
    const rawVisibleText = (anchor.textContent || '').trim();
    const visibleText = rawVisibleText.replace(/\u2026/g, '').trim();
    if (isMentionText(visibleText)) return visibleText;
    if (/^(#|＃)\S+/.test(visibleText) || /^\$\w+/.test(visibleText)) return visibleText;

    const fiberExpandedUrl = findReactExpandedUrl(anchor);
    if (fiberExpandedUrl) return fiberExpandedUrl;

    const candidates = [
      anchor.getAttribute('title'),
      anchor.getAttribute('data-expanded-url'),
      anchor.getAttribute('data-full-url'),
      anchor.getAttribute('data-url'),
      anchor.getAttribute('aria-label'),
      anchor.href,
    ]
      .map(normalizeUrl)
      .filter(Boolean);

    for (const candidate of candidates) {
      try {
        const url = new URL(candidate);
        if (/^(x|twitter)\.com$/i.test(url.hostname) && isMentionText(visibleText)) {
          return visibleText;
        }
        if (/^t\.co$/i.test(url.hostname)) continue;
        return candidate.replace('twitter.com', 'x.com');
      } catch {
        /* ignore malformed candidate */
      }
    }

    const lowerVisibleText = rawVisibleText.toLowerCase();
    const isTcoVisibleLink =
      lowerVisibleText.startsWith('http://t.co/') || lowerVisibleText.startsWith('https://t.co/');
    if (looksLikeUrlText(rawVisibleText) && !isTcoVisibleLink) {
      return rawVisibleText;
    }

    return visibleText || normalizeUrl(anchor.href);
  };

  const serializeTweetNode = (node) => {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return node.textContent || '';
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const el = /** @type {HTMLElement} */ (node);
    const tag = el.tagName;

    if (tag === 'BR') return '\n';
    if (tag === 'IMG') {
      const alt = el.getAttribute('alt') || '';
      return alt && alt !== 'Image' ? alt : '';
    }
    if (tag === 'A') return pickAnchorText(/** @type {HTMLAnchorElement} */ (el));

    /* Anchorless link inside a quoted tweet: emit the full expanded URL once
       at its wrapper span, before walking its aria-hidden display chunks.
       Note: do not drop aria-hidden text nodes here — X uses them for the
       visible pieces of URLs (e.g. "https://", the path tail, ellipsis). */
    const fiberExpandedUrl = findReactExpandedUrl(el);
    if (fiberExpandedUrl) return fiberExpandedUrl;

    let text = '';
    for (const child of el.childNodes) {
      text += serializeTweetNode(child);
    }
    return text;
  };

  const cleanTextBlock = (block) => serializeTweetNode(block);

  // Find the quoted tweet's status URL inside an article (if any)
  const findQuotedTweetUrl = (article) => {
    // Locate the quote card(s): the container around each quoted tweetText.
    const quoteCards = new Set();
    for (const block of article.querySelectorAll('div[data-testid="tweetText"]')) {
      if (!isInsideQuote(block)) continue;
      let node = block.parentElement;
      while (node && node !== article) {
        const testid = node.getAttribute && node.getAttribute('data-testid');
        const role = node.getAttribute && node.getAttribute('role');
        if (testid === 'quoteTweet') {
          quoteCards.add(node);
          break;
        }
        if (role === 'link' && node.querySelector('[data-testid="User-Name"]')) {
          quoteCards.add(node);
          break;
        }
        node = node.parentElement;
      }
    }

    const urlFromDom = (root) => {
      const anchors = [];
      if (root.matches && root.matches('a[href*="/status/"]')) anchors.push(root);
      anchors.push(...root.querySelectorAll('a[href*="/status/"]'));
      for (const a of anchors) {
        const url = canonicalStatusUrl(a.getAttribute('href') || a.href);
        if (url) return url;
      }
      return null;
    };

    for (const card of quoteCards) {
      // Current X: the quote card is a div[role=link] with no href; the
      // target lives only in React props as link.pathname.
      const reactLinkUrl = findReactLinkPath(card);
      if (reactLinkUrl) return reactLinkUrl;

      const domUrl = urlFromDom(card);
      if (domUrl) return domUrl;

      const reactQuotedUrl = findReactQuotedPermalink(card);
      if (reactQuotedUrl) return reactQuotedUrl;
    }

    // Last resort for quote cards whose structure we did not recognise:
    // ask the article's React props for the quoted status permalink.
    const reactQuotedUrl = findReactQuotedPermalink(article);
    if (reactQuotedUrl) return reactQuotedUrl;

    // Legacy fallback: a status anchor inside the article that is not the
    // main tweet's own timestamp link.
    const mainTimeEl = article.querySelector('time');
    const mainTimeLink = mainTimeEl ? mainTimeEl.closest('a') : null;
    for (const a of article.querySelectorAll('a[href*="/status/"]')) {
      if (mainTimeLink && a === mainTimeLink) continue;
      if (isInsideQuote(a)) {
        const url = canonicalStatusUrl(a.getAttribute('href') || a.href);
        if (url) return url;
      }
    }
    return null;
  };

  const extractText = (article) => {
    const allBlocks = Array.from(article.querySelectorAll('div[data-testid="tweetText"]'));
    if (!allBlocks.length) return '';

    const mainParts = [];
    const quoteParts = [];
    for (const block of allBlocks) {
      const text = cleanTextBlock(block);
      if (isInsideQuote(block)) {
        quoteParts.push(text);
      } else {
        mainParts.push(text);
      }
    }

    let text = mainParts.join('\n');
    if (quoteParts.length) {
      const quoteUrl = findQuotedTweetUrl(article);
      const quoteLines = ['Quote'];
      if (quoteUrl) quoteLines.push(quoteUrl);
      quoteLines.push(quoteParts.join('\n'));
      text += '\n' + quoteLines.join('\n');
    }

    text = text.replace(/\b(Show|Read|See) more\b/gi, '').trim();
    text = text.replace(/\s*\n\s*/g, '\n');
    text = text.replace(/\n{3,}/g, '\n\n');
    text = text.replace(/[ \t]+/g, ' ');
    text = text.replace(/\n /g, '\n').replace(/ \n/g, '\n');
    return text.trim();
  };

  const getMainTweetTextSnapshot = (article) => {
    const blocks = Array.from(article.querySelectorAll('div[data-testid="tweetText"]'));
    return blocks
      .filter((block) => !isInsideQuote(block))
      .map((block) => ((block.innerText || '').trim() || cleanTextBlock(block).trim()))
      .filter(Boolean)
      .join('\n')
      .replace(/\s+/g, ' ')
      .trim();
  };

  const expandTweetText = async (article) => {
    const isLikelyExpander = (node) => {
      const label = (
        node.getAttribute('aria-label') ||
        node.getAttribute('title') ||
        node.innerText ||
        ''
      )
        .trim()
        .toLowerCase();
      if (!label) return false;
      if (label.includes('repl')) return false;
      return (
        label.includes('show more') ||
        label.includes('read more') ||
        label.includes('see more')
      );
    };

    const isInTweetText = (node) =>
      !!(node.closest('[data-testid="tweetText"]') || node.closest('div[lang]'));

    const collectExpanders = (requireTweetText) => {
      const candidates = new Set();
      const selectors = [
        '[data-testid="tweet-text-show-more-link"]',
        '[data-testid="tweet-text-show-more-button"]',
        'button',
        'div[role="button"]',
        'span[role="button"]',
        'a[role="button"]',
        'a',
      ];
      const nodes = Array.from(article.querySelectorAll(selectors.join(',')));
      for (const node of nodes) {
        if (!node || node.closest('article') !== article) continue;
        if (!isLikelyExpander(node)) continue;
        if (requireTweetText && !isInTweetText(node)) continue;
        candidates.add(node);
      }
      return Array.from(candidates);
    };

    let expanded = false;
    const beforeSnapshot = getMainTweetTextSnapshot(article);
    const strictExpanders = collectExpanders(true);
    const expanders = strictExpanders.length ? strictExpanders : collectExpanders(false);

    for (const node of expanders) {
      const clickable = node.closest('div[role="button"],button') || node;
      try {
        clickable.click();
        expanded = true;
      } catch {
        /* ignore */
      }
    }
    if (expanded) {
      const deadline = Date.now() + EXPAND_SETTLE_TIMEOUT_MS;
      while (Date.now() < deadline) {
        const currentSnapshot = getMainTweetTextSnapshot(article);
        if (
          !collectExpanders(false).length ||
          (currentSnapshot && currentSnapshot !== beforeSnapshot)
        ) {
          break;
        }
        await sleep(EXPAND_SETTLE_POLL_MS);
      }
      await sleep(80);
    }
    return expanded;
  };

  const clickLoadMore = () => {
    /* Only click safe pagination/retry buttons; avoid "show more replies". */
    const allow = ['retry', 'try again', 'show more results', 'show more'];
    const deny = ['reply', 'repl', 'replies'];
    const buttons = Array.from(document.querySelectorAll('button,div[role="button"]'));
    for (const btn of buttons) {
      const label = (btn.innerText || '').trim().toLowerCase();
      if (!label) continue;
      if (deny.some((d) => label.includes(d))) continue;
      if (allow.some((t) => label.includes(t))) {
        try {
          btn.click();
          return true;
        } catch {
          /* ignore */
        }
      }
    }
    return false;
  };

	// Return true if an element is inside a quoted-tweet container.
	// Detection: walk up from el toward the article; if we hit a div[role="link"]
	// that has its own User-Name but does NOT contain the article's main <time>,
	// it's a quoted-tweet card.  (The main tweet wrapper also has role="link" +
	// User-Name, but it contains the <time> element used for the timestamp.)
	const isInsideQuote = (el) => {
		const article = el.closest('article');
		if (!article) return false;
		// fast path: X's official data-testid (may or may not exist)
		const qt = el.closest('[data-testid="quoteTweet"]');
		if (qt && article.contains(qt) && qt !== article) return true;
		// The article's main <time> element distinguishes the main tweet wrapper
		// from a quoted-tweet card (which has its own separate <time> or none).
		const mainTime = article.querySelector('time');
		let node = el.parentElement;
		while (node && node !== article) {
			if (
				node.getAttribute('role') === 'link' &&
				node.querySelector('[data-testid="User-Name"]') &&
				(!mainTime || !node.contains(mainTime))
			) {
				return true;
			}
			node = node.parentElement;
		}
		return false;
	};

	// Find the main tweet's status link.  Strategy:
	//  1. Best: the <a> that wraps the <time> element (always the main tweet's timestamp)
	//  2. Fallback: first handle-matching status link NOT inside a quoteTweet container
	const pickMainTimeLink = (article) => {
		const handleLower = HANDLE.replace('@','').toLowerCase();

		const isHandleStatusLink = (a) => {
			try {
				const parts = new URL(a.href).pathname.split('/').filter(Boolean);
				return parts.length >= 3
					&& parts[0].toLowerCase() === handleLower
					&& parts[1] === 'status';
			} catch { return false; }
		};

		// Strategy 1: link wrapping <time>
		const timeEl = article.querySelector('time');
		if (timeEl) {
			const timeLink = timeEl.closest('a[href*="/status/"]');
			if (timeLink && isHandleStatusLink(timeLink) && !isInsideQuote(timeLink)) {
				return timeLink;
			}
		}

		// Strategy 2: first non-quoted status link
		const anchors = Array.from(article.querySelectorAll('a[href*="/status/"]'));
		for (const a of anchors) {
			if (isHandleStatusLink(a) && !isInsideQuote(a)) return a;
		}

		console.debug('[LJ backup] No main status link found; skipping article');
		return null;
	};

	const parseTweet = (article) => {
		const link = pickMainTimeLink(article);
		if (!link) {
			console.debug('Skipped article (no self-status link)', article);
			return null;
		}

		const idMatch = link.href.match(/status\/(\d+)/);
		if (!idMatch) return null;
		const id = idMatch[1];
		if (BANNED_IDS.has(id)) return null;

		// rewrite URL to x.com
		let url = link.href.split('?')[0].replace('twitter.com', 'x.com');

		// strong handle check using URL path
		let handleFromUrl = '';
		try {
			const u = new URL(url);
			const parts = u.pathname.split('/').filter(Boolean);
			if (parts.length >= 2 && parts[1] === 'status') {
				handleFromUrl = ensureAt(parts[0]);
			}
		} catch {}

		// extract display name and handle text (first header OUTSIDE any quote)
		const userNameContainers = Array.from(
			article.querySelectorAll('div[data-testid="User-Name"]')
		);
		const userNameContainer =
			userNameContainers.find((container) => !isInsideQuote(container)) ||
			userNameContainers[0];
		let displayName = '';
		let handleFromSpans = '';
		if (userNameContainer) {
			const spans = Array.from(userNameContainer.querySelectorAll('span'))
				.map((span) => (span.textContent || '').trim())
				.filter(Boolean);
			handleFromSpans = spans.find((text) => text.startsWith('@')) || '';
			displayName = spans.find((text) => !text.startsWith('@')) || '';
		}

		const handle = ensureAt(handleFromUrl || handleFromSpans);
		if (!handle || handle.toLowerCase() !== HANDLE.toLowerCase()) {
			return null; // skip if not your tweet
		}

		// Veto: card visibly attributed to a different author = reposted content.
		// X renders repost rows with the original author's header even when the
		// permalink points at your own repost share URL.
		if (
			handleFromSpans &&
			ensureAt(handleFromSpans).toLowerCase() !== HANDLE.toLowerCase()
		) {
			console.debug('Skipped article (forward/repost by another author)', article);
			return null;
		}

		// pull the timestamp from the first <time> in the article
		const timeEl = article.querySelector('time');
		const timeLine = formatTime(timeEl?.getAttribute('datetime') || '');

		const text = extractText(article);

		return {
			id,
			url,
			displayName,
			handle,
			text,
			timeLine,
			isStop: STOP_ID && id === STOP_ID,
			isRepost: isRepost(article),
		};
	};

  const formatBlock = (tweet) => {
    if (!tweet) return '';
    const indent = '  ';
    const headerName = tweet.displayName
      ? `${indent}${tweet.displayName} ${tweet.handle}`
      : `${indent}${tweet.handle || HANDLE}`;

    const lines = [
      `${indent}* ${tweet.url}`,
      headerName,
      '',
      tweet.text,
      tweet.timeLine,
    ];

    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd();
  };

  const shouldPreferParsedTweet = (current, candidate) => {
    if (!current) return true;

    const currentText = (current.text || '').trim();
    const candidateText = (candidate.text || '').trim();

    if (!currentText && candidateText) return true;
    if (!candidateText || candidateText === currentText) return false;
    if (candidateText.length > currentText.length) return true;
    if (candidateText.includes(currentText)) return true;
    if (!current.timeLine && candidate.timeLine) return true;

    return false;
  };

  const tweetsById = new Map();
  const seenIds = new Set();
  const collectedIdsInOrder = [];

  let foundStop = false;
  let idleLoops = 0;

  const getArticles = () => {
    const timeline =
      document.querySelector('div[aria-label^="Timeline"]') ||
      document.querySelector('main');
    const scope = timeline || document;
    return Array.from(scope.querySelectorAll('article[data-testid="tweet"], article'));
  };

  setStatus('Scanning... loop 0/' + MAX_SCROLL_LOOPS);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') requestStop();
  });
  statusEl.addEventListener('click', requestStop);
  window.ljBackupStop = requestStop; /* manual console stop: ljBackupStop() */

  for (
    let loops = 0;
    loops < MAX_SCROLL_LOOPS && idleLoops <= MAX_IDLE_LOOPS && !foundStop && !window[STOP_FLAG];
    loops++
  ) {
    let progressThisPass = 0;

    for (const article of getArticles()) {
      if (isNestedTweet(article)) continue; /* skip quoted/embedded tweets */

      await expandTweetText(article);

      const parsed = parseTweet(article);
      if (!parsed || parsed.isRepost) continue;

      if (parsed.isStop) foundStop = true;
      if (seenIds.has(parsed.id)) {
        const existing = tweetsById.get(parsed.id);
        if (shouldPreferParsedTweet(existing, parsed)) {
          tweetsById.set(parsed.id, parsed);
          progressThisPass += 1;
          console.debug(
            `[LJ backup] updated ${parsed.id} ${parsed.url} (${parsed.text.slice(0, 60)}...)`
          );
        }
        continue;
      }

      seenIds.add(parsed.id);
      tweetsById.set(parsed.id, parsed);
      collectedIdsInOrder.push(parsed.id);

      console.debug(`[LJ backup] +${parsed.id} ${parsed.url} (${parsed.text.slice(0, 60)}...)`);
      await appendLive(formatBlock(parsed));
      progressThisPass += 1;
    }

    if (foundStop) break;

    idleLoops = progressThisPass === 0 ? idleLoops + 1 : 0;
    setStatus(
      `Scanning... loop ${loops + 1}/${MAX_SCROLL_LOOPS} | kept ${tweetsById.size} | idle ${idleLoops}`
    );

    clickLoadMore();

    const nearBottom =
      document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
    const target =
      nearBottom < window.innerHeight * 2
        ? document.documentElement.scrollHeight
        : window.scrollY + window.innerHeight * 2;
    window.scrollTo({ top: target, behavior: 'smooth' });
    await sleep(SCROLL_DELAY_MS);
  }

  // Output order is the order we collected top-level tweets in (prevents quote-tweet hijack)
  const outputIds = [];
  for (const id of collectedIdsInOrder) {
    if (STOP_ID && id === STOP_ID) break;
    outputIds.push(id);
  }

  if (!outputIds.length) {
    setStatus('No new posts above STOP.');
    setTimeout(() => statusEl.remove(), 4000);
    alert('No new posts found above the STOP tweet.');
    return;
  }

  const blocks = outputIds
    .map((id) => tweetsById.get(id))
    .filter(Boolean)
    .map((tweet) => formatBlock(tweet))
    .filter((block) => block.trim().length > 0);

  const output = blocks.join('\n\n');

  if (!output.trim()) {
    setStatus('Collected posts were empty after formatting.');
    setTimeout(() => statusEl.remove(), 4000);
    alert('Collected posts were empty after formatting.');
    return;
  }

  let stopWarning = '';
  if (STOP_ID && !foundStop) {
    stopWarning = `\n\nWARNING: STOP tweet ${STOP_ID} was not reached before scrolling stopped.`;
  }

  setStatus(`Done. Saved ${outputIds.length} post(s).`);

  try {
    await navigator.clipboard.writeText(output);
  } catch {
    /* Clipboard permissions are optional */
  }

  const blob = new Blob([output], { type: 'text/plain;charset=utf-8' });
  const downloadUrl = URL.createObjectURL(blob);
  const downloadLink = document.createElement('a');
  downloadLink.href = downloadUrl;
  downloadLink.download = 'twitter-LJ-posts-archive-block.txt';
  document.body.appendChild(downloadLink);
  downloadLink.click();
  downloadLink.remove();
  URL.revokeObjectURL(downloadUrl);

  const overlay = document.createElement('textarea');
  overlay.value = output;
  Object.assign(overlay.style, {
    position: 'fixed',
    top: '5%',
    left: '5%',
    width: '90%',
    height: '80%',
    zIndex: 999999,
    background: '#fff',
    color: '#000',
    padding: '10px',
    border: '2px solid #333',
    fontFamily: 'monospace',
    fontSize: '12px',
  });

  overlay.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') overlay.remove();
  });

  document.body.appendChild(overlay);
  overlay.focus();
  overlay.select();

  alert('New posts copied/downloaded. You can also copy from the big textarea (Esc to close).' + stopWarning);
  setTimeout(() => statusEl.remove(), 6000);
})();

/* CREATE_BOOKMARKLET_COPY: the minified .txt (plus clipboard copy) is built by
   scripts/build-bookmarklet.js via `make twitter-LJ-posts-archive-bookmarklet.txt`.
   Keep this marker verbatim — the build splits the source at it. */
