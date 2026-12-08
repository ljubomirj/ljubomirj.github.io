// File: scripts.js

// *** NEW: Global array to store conversation history ***
let chatHistory = [];

// Load the sidebar from the external file
function loadSidebar() {
    fetch('sidebar.html')
        .then(response => response.text())
        .then(data => {
            document.getElementById('sidebar').innerHTML = data;
        })
        .catch(error => {
            console.error('Error loading sidebar:', error);
        });
}

// Initialize collapsible subpages inside list items
function initSubpageToggles() {
    const makeHandler = (el, targetId, src) => async (evt) => {
        // Allow click or Enter/Space key
        if (evt.type === 'keydown' && !(evt.key === 'Enter' || evt.key === ' ')) return;
        evt.preventDefault();
        await toggleSubpage(targetId, src, el);
    };

    // Bind to explicit toggle controls
    document.querySelectorAll('.li-toggle').forEach(el => {
        const targetId = el.getAttribute('aria-controls') || el.dataset.target;
        const src = el.dataset.src;
        el.addEventListener('click', makeHandler(el, targetId, src));
        el.addEventListener('keydown', makeHandler(el, targetId, src));
    });

    // Also bind clicking the text to toggle
    document.querySelectorAll('.li-text').forEach(el => {
        const targetId = el.dataset.target || el.getAttribute('aria-controls');
        const src = el.dataset.src;
        if (targetId && src) {
            el.style.userSelect = 'none';
            el.addEventListener('click', makeHandler(el.previousElementSibling || el, targetId, src));
        }
    });
}

// Initialize inline section toggles within loaded content (e.g., logbook entries)
function initInlineToggles() {
    const makeHandler = (el, targetId) => (evt) => {
        if (evt.type === 'keydown' && !(evt.key === 'Enter' || evt.key === ' ')) return;
        evt.preventDefault();
        toggleSection(targetId, el);
    };

    document.querySelectorAll('.sec-toggle').forEach(el => {
        const targetId = el.getAttribute('aria-controls') || el.dataset.target;
        if (!targetId) return;
        el.addEventListener('click', makeHandler(el, targetId));
        el.addEventListener('keydown', makeHandler(el, targetId));
    });

    document.querySelectorAll('.sec-text').forEach(el => {
        const targetId = el.dataset.target || el.getAttribute('aria-controls');
        if (!targetId) return;
        el.style.userSelect = 'none';
        el.style.cursor = 'pointer';
        el.addEventListener('click', makeHandler(el.previousElementSibling || el, targetId));
    });
}

function toggleSection(targetId, toggleEl) {
    const container = document.getElementById(targetId);
    if (!container) return;
    const isHidden = container.hasAttribute('hidden');
    if (isHidden) {
        container.removeAttribute('hidden');
        if (toggleEl) toggleEl.setAttribute('aria-expanded', 'true');
        if (toggleEl && (toggleEl.classList.contains('li-toggle') || toggleEl.classList.contains('sec-toggle'))) toggleEl.textContent = '−';
    } else {
        container.setAttribute('hidden', '');
        if (toggleEl) toggleEl.setAttribute('aria-expanded', 'false');
        if (toggleEl && (toggleEl.classList.contains('li-toggle') || toggleEl.classList.contains('sec-toggle'))) toggleEl.textContent = '+';
    }
}

async function toggleSubpage(targetId, srcUrl, toggleEl) {
    const container = document.getElementById(targetId);
    if (!container) return;

    const isHidden = container.hasAttribute('hidden');
    if (isHidden) {
        // Load once on first open
        if (!container.dataset.loaded && srcUrl) {
            try {
                const resp = await fetch(srcUrl, { cache: 'no-store' });
                if (!resp.ok) throw new Error(`Failed to load ${srcUrl}: ${resp.status}`);
                const html = await resp.text();
                container.innerHTML = html;
                container.dataset.loaded = 'true';
                // Bind inline toggles inside the newly injected content
                initInlineToggles();
            } catch (e) {
                console.error(e);
                container.innerHTML = `<div class="tweet">Failed to load content: ${e}</div>`;
                container.dataset.loaded = 'true';
            }
        }
        container.removeAttribute('hidden');
        if (toggleEl) toggleEl.setAttribute('aria-expanded', 'true');
        if (toggleEl && toggleEl.classList.contains('li-toggle')) toggleEl.textContent = '−';
    } else {
        container.setAttribute('hidden', '');
        if (toggleEl) toggleEl.setAttribute('aria-expanded', 'false');
        if (toggleEl && toggleEl.classList.contains('li-toggle')) toggleEl.textContent = '+';
    }
}

// Show image
function showImage(imageId) {
    var img = document.getElementById(imageId);
    img.style.display = 'block'; // Show the image
}

// Show or hide image, depending on the current state
function toggleShowImage(imageId) {
    var img = document.getElementById(imageId);
    if (img.style.display === 'none' || img.style.display === '') {
        // Show the image
        img.style.display = 'block';
    } else {
        // Hide the image
        img.style.display = 'none';
    }
}

// Zoom or unzoom image, depending on the current state
function zoomImage(img) {
    // Check the current width to toggle between states
    if (img.style.width === '100%' || img.style.width === '') {
        // Zoom in
        img.style.imageRendering = 'pixelated';
        img.style.width = 'auto';
        img.style.height = 'auto';
    } else {
        // Reset to original state
        img.style.imageRendering = 'auto';
        img.style.width = '100%';
        img.style.height = 'auto';
    }
}

// Chat functions
function addMessage(text, isUser) {
    const messagesDiv = document.getElementById('messages');
    const msgDiv = document.createElement('div');
    msgDiv.className = isUser ? 'user-msg' : 'ai-msg';
    // Basic sanitation to prevent raw HTML injection, consider a proper library for production
    // Note: Be careful with just replacing < and > - might break legitimate uses if AI generates HTML/XML examples.
    // Consider a more robust sanitizer or displaying code blocks differently if that's needed.
    const safeText = text.replace(/</g, "<").replace(/>/g, ">");
    msgDiv.innerHTML = safeText.replace(/\n/g, '<br>'); // Replace newlines after sanitizing
    messagesDiv.appendChild(msgDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

// Simple retrieval function
function retrieveContext(query, knowledgeBase, topK = 300) {
    if (!knowledgeBase || knowledgeBase.length === 0) return "";

    const terms = query.toLowerCase().split(/\s+/).filter(t => t.length > 3); // Filter short words
    if (terms.length === 0) return "";

    // Score chunks based on term frequency
    const scoredChunks = knowledgeBase.map(chunk => {
        let score = 0;
        const contentLower = chunk.content.toLowerCase();
        for (const term of terms) {
            if (contentLower.includes(term)) {
                score += 1;
            }
        }
        return { ...chunk, score };
    });

    // Sort by score descending
    scoredChunks.sort((a, b) => b.score - a.score);

    // Take top K
    const topChunks = scoredChunks.slice(0, topK).filter(c => c.score > 0);

    if (topChunks.length === 0) return "";

    console.log("Retrieved chunks:", topChunks.map(c => ({ source: c.source, score: c.score })));

    return topChunks.map(c => `[Source: ${c.source}]\n${c.content}`).join("\n\n");
}

function triggerSendMessage() {
    const inputElement = document.getElementById('user-input');
    const messageText = inputElement.value.trim(); // Trim whitespace

    if (!messageText) {
        console.error("Message is empty");
        return; // Don't send empty messages
    }

    // *** Initialize history with system prompt if it's the first message ***
    if (chatHistory.length === 0) {
        if (typeof systemPrompt !== 'undefined' && systemPrompt) {
            chatHistory.push({ role: "system", content: systemPrompt });
            console.log("Chat history initialized.");
        } else {
            console.warn("System prompt is undefined or empty. Using a default.");
            chatHistory.push({ role: "system", content: "You are a helpful assistant." });
        }
    }

    // Display user message immediately
    addMessage(messageText, true);

    // Server now handles RAG via semantic embeddings; send the raw user message.
    chatHistory.push({ role: "user", content: messageText });
    console.log("History after user turn:", JSON.stringify(chatHistory, null, 2));

    // Disable input and button while waiting
    inputElement.disabled = true;
    const sendButton = inputElement.nextElementSibling; // Assumes button is right after input
    if (sendButton) sendButton.disabled = true;

    // Call the async function to send message and handle response
    // *** Pass a *copy* of the current history to avoid potential race conditions ***
    sendMessage([...chatHistory], inputElement, sendButton);

    inputElement.value = ''; // Clear input after initiating send
}

// *** Function signature changed: now takes the history array ***
async function sendMessage(currentHistoryToSend, inputElement, sendButton) {
    console.log("Sending history to proxy:", currentHistoryToSend);

    try {
        const response = await fetch('https://ljubomirj-github-io.vercel.app/api/proxy', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            // *** Send the entire history array under the 'messages' key ***
            body: JSON.stringify({
                messages: currentHistoryToSend
            }),
        });

        console.log("Response status:", response.status);

        if (!response.ok) {
            console.error("Fetch failed with status:", response.status);
            let errorText = await response.text();
            try {
                const errorJson = JSON.parse(errorText);
                errorText = errorJson.error || errorText;
                console.error("Error response body (JSON):", errorJson);
            } catch (e) {
                console.error("Error response body (Text):", errorText);
            }
            addMessage(`Sorry, an error occurred (${response.status}): ${errorText}`, false); // Display error to user
            // *** Do NOT add failed response to history ***
            return; // Stop processing
        }

        const data = await response.json();
        console.log("Received data:", data);

        // *** IMPORTANT: Check the structure returned by *your proxy* (which should match OpenRouter's) ***
        if (data && data.choices && data.choices.length > 0 && data.choices[0].message && data.choices[0].message.content) {
            const aiMessageContent = data.choices[0].message.content;
            addMessage(aiMessageContent, false); // Display AI message

            // *** Add the AI's response to the global history ***
            // Ensure the role is 'assistant' as expected by the API standard
            chatHistory.push({ role: "assistant", content: aiMessageContent });
            console.log("History after AI turn:", JSON.stringify(chatHistory, null, 2));

        } else {
            console.error("Unexpected response structure from proxy/AI:", data);
            addMessage("Sorry, I received an unexpected response from the AI.", false);
            // *** Do NOT add failed/malformed response to history ***
        }

    } catch (error) {
        console.error("Error during fetch/processing:", error);
        addMessage("Sorry, a network error occurred. Please try again.", false);
    } finally {
        if (inputElement) inputElement.disabled = false;
        if (sendButton) sendButton.disabled = false;
        if (inputElement) inputElement.focus(); // Set focus back to input
    }
}

// ===================== Site search (footer widget) =====================
// Spec: [Search] [input] ( ) this page / (•) site, in the footer row next to
// the LJ HPD signature. Queries are BM25 over the prebuilt MiniSearch index
// (search-index.json, built by scripts/build-search-index.js); queries given
// as /pattern/ or re:pattern run as regex passes over the full texts
// (search-texts.json, fetched lazily). Results deep-link into the page
// (tweet chunks carry their div id as anchor); non-anchored chunks are
// located by text. Phase 3 will fuse MiniLM semantic results via RRF.
(function () {
    const SEARCH_INDEX_URL = 'search-index.json';
    const SEARCH_TEXTS_URL = 'search-texts.json';
    const MINISEARCH_URL = 'search/minisearch.js';
    const MAX_HITS = 25;

    let indexPromise = null; // { ms, docs: Map }
    let textsPromise = null; // array of full chunk texts

    function loadScript(url) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = url;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Failed to load ' + url));
            document.head.appendChild(s);
        });
    }

    function ensureIndex() {
        if (!indexPromise) {
            indexPromise = loadScript(MINISEARCH_URL)
                .then(() => fetch(SEARCH_INDEX_URL))
                .then(r => { if (!r.ok) throw new Error(r.status + ' ' + SEARCH_INDEX_URL); return r.json(); })
                .then(payload => {
                    const ms = window.MiniSearch.loadJS(payload.ms, {
                        idField: 'id',
                        fields: ['title', 'text'],
                        storeFields: ['page', 'page_title', 'anchor', 'title'],
                        searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 3 } },
                    });
                    // Full docs (with snippet) for enriching BM25 results:
                    // storeFields excludes snippet to keep the index slim.
                    return { ms, docs: payload.docs, docsById: new Map(payload.docs.map(d => [d.id, d])) };
                });
            indexPromise.catch(() => { indexPromise = null; });
        }
        return indexPromise;
    }

    function ensureTexts() {
        if (!textsPromise) {
            textsPromise = fetch(SEARCH_TEXTS_URL)
                .then(r => { if (!r.ok) throw new Error(r.status + ' ' + SEARCH_TEXTS_URL); return r.json(); });
        }
        return textsPromise;
    }

    function currentPage() {
        return (location.pathname.split('/').pop() || 'index.html');
    }

    function parseQuery(q) {
        const slashed = q.match(/^\/([\s\S]+)\/$/);
        if (slashed) return { type: 'regex', pattern: slashed[1] };
        if (q.startsWith('re:')) return { type: 'regex', pattern: q.slice(3).trim() };
        return { type: 'lexical', query: q };
    }

    function escapeHtml(s) {
        return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function escapeRegExp(s) {
        return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    // Mark query terms inside a snippet (lexical mode only; regex snippets
    // get their own marking from the match itself).
    function markSnippet(snippet, query) {
        let html = escapeHtml(snippet);
        for (const term of query.split(/\s+/).filter(t => t.length > 1)) {
            html = html.replace(new RegExp('(' + escapeRegExp(escapeHtml(term)) + ')', 'gi'), '<mark>$1</mark>');
        }
        return html;
    }

    async function runQuery(q, scope) {
        const parsed = parseQuery(q);
        const samePage = d => d.page === currentPage();
        if (parsed.type === 'regex') {
            const [{ docs }, texts] = await Promise.all([ensureIndex(), ensureTexts()]);
            const re = new RegExp(parsed.pattern, 'i');
            const hits = [];
            for (const d of docs) {
                if (scope === 'page' && !samePage(d)) continue;
                const m = re.exec(texts[d.id]);
                if (m) {
                    const start = Math.max(0, m.index - 60);
                    hits.push({ doc: d, snippet: (start > 0 ? '…' : '') + texts[d.id].slice(start, m.index + 100).trim() + '…', matchText: m[0] });
                    if (hits.length >= MAX_HITS) break;
                }
            }
            return { hits, query: parsed };
        }
        const { ms, docsById } = await ensureIndex();
        const results = ms.search(parsed.query).filter(r => scope === 'site' || samePage(r));
        return {
            hits: results.slice(0, MAX_HITS).map(r => {
                const full = docsById.get(r.id) || {};
                // Merge snippet into the doc (BM25 results only carry
                // storeFields; snippet doubles as locate text for non-anchored
                // chunks). No date: tweet titles already embed the timestamp.
                const doc = { ...r, snippet: full.snippet || '' };
                return { doc, snippet: doc.snippet };
            }),
            query: parsed,
        };
    }

    // ---- locating & highlight ----
    function flashRect(rect) {
        const div = document.createElement('div');
        div.className = 'lj-flash';
        div.style.left = (rect.left + window.scrollX - 4) + 'px';
        div.style.top = (rect.top + window.scrollY - 4) + 'px';
        div.style.width = (rect.width + 8) + 'px';
        div.style.height = (rect.height + 8) + 'px';
        document.body.appendChild(div);
        setTimeout(() => { div.style.opacity = '0'; }, 1400);
        setTimeout(() => div.remove(), 2800);
    }

    function flashElement(el) {
        el.scrollIntoView({ block: 'center' });
        flashRect(el.getBoundingClientRect());
    }

    function locateByText(needleFull) {
        // The needle (a chunk snippet head) may straddle element boundaries
        // (chunks join <p>/<li>/<br> runs with newlines), so search a
        // walker-concatenated, whitespace-normalized string instead of
        // per-node text, then map the match back to raw text-node offsets.
        const needle = needleFull.replace(/\s+/g, ' ').trim().slice(0, 30);
        if (!needle) return false;
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        // Build the joined string once: appending to one growing string while
        // testing all.endsWith()/startsWith() per node re-flattens the rope
        // each step (O(n²) — ~40 s on the 6 MB archive page). Collect pieces
        // with a running length instead, then join.
        const pieces = [];
        const ranges = []; // { node, skip, start, end } — offsets in the joined text
        let length = 0;
        let lastSpace = true; // seam state: '' counts as ending in a space
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.nodeValue || !n.nodeValue.trim()) continue;
            const piece = n.nodeValue.replace(/\s+/g, ' ');
            let skip = 0;
            // Collapse a redundant leading space when the seam already has one.
            if (piece.startsWith(' ') && lastSpace) skip = 1;
            if (skip >= piece.length) continue;
            if (!lastSpace && !piece.startsWith(' ')) {
                pieces.push(' ');
                length += 1;
            }
            ranges.push({ node: n, skip, start: length, end: length + piece.length - skip });
            pieces.push(piece.slice(skip));
            length += piece.length - skip;
            lastSpace = piece.endsWith(' ');
        }
        const all = pieces.join('');
        // Exact needle first, then progressively shorter prefixes — the DOM
        // text may normalize slightly differently than the indexed chunk.
        for (const len of [needle.length, 20, 12]) {
            const probe = needle.slice(0, len);
            const idx = all.indexOf(probe);
            if (idx === -1) continue;
            let r = null;
            for (const rg of ranges) {
                if (idx >= rg.start && idx < rg.end) { r = rg; break; }
            }
            if (!r) continue;
            const value = r.node.nodeValue;
            const normToRaw = (pieceOff) => {
                // piece offset (incl. the skipped leading space) -> raw index;
                // whitespace runs collapse to one normalized space.
                let raw = 0, norm = 0;
                while (norm < pieceOff && raw < value.length) {
                    raw++;
                    if (/\s/.test(value[raw - 1])) {
                        while (raw < value.length && /\s/.test(value[raw])) raw++;
                        norm++;
                    } else norm++;
                }
                return raw;
            };
            const rawStart = normToRaw(idx - r.start + r.skip);
            const endPiece = idx - r.start + r.skip + probe.length;
            const rawEnd = Math.min(normToRaw(endPiece), value.length);
            if (rawEnd <= rawStart) continue;
            const range = document.createRange();
            range.setStart(r.node, rawStart);
            range.setEnd(r.node, rawEnd);
            const rect = range.getBoundingClientRect();
            window.scrollTo({ top: window.scrollY + rect.top - window.innerHeight / 3, behavior: 'smooth' });
            flashRect(range.getBoundingClientRect());
            return range;
        }
        return null;
    }

    async function locateInPage(doc, textHead) {
        if (doc && doc.anchor) {
            const el = document.getElementById(doc.anchor);
            if (el) { flashElement(el); return true; }
        }
        return !!(textHead && locateByText(textHead));
    }

    function pendingKey() { return 'ljSearchPending'; }

    async function openHit(hit) {
        const d = hit.doc;
        const texts = hit.snippet && !d.anchor ? await ensureTexts().then(t => t[d.id]).catch(() => null) : null;
        if (d.page === currentPage()) {
            await locateInPage(d, texts || (d.snippet || ''));
            closeResults();
            return;
        }
        try { sessionStorage.setItem(pendingKey(), JSON.stringify({ anchor: d.anchor || '', textHead: d.snippet || '', page: d.page })); } catch (e) { /* private mode */ }
        closeResults();
        location.href = d.anchor ? d.page + '#' + d.anchor : d.page;
    }

    function consumePending() {
        try {
            const raw = sessionStorage.getItem(pendingKey());
            if (!raw) return;
            sessionStorage.removeItem(pendingKey());
            const p = JSON.parse(raw);
            if (p.page !== currentPage()) return;
            // Give the page a beat to lay out, then locate and flash.
            setTimeout(() => locateInPage(p.anchor ? { anchor: p.anchor } : null, p.textHead), 400);
        } catch (e) { /* ignore */ }
    }

    // ---- UI ----
    let panel = null, input = null, hits = [], selected = -1;

    function closeResults() {
        if (panel) { panel.hidden = true; panel.innerHTML = ''; }
        hits = []; selected = -1;
    }

    function renderPanel(list, query) {
        panel.innerHTML = '';
        hits = list;
        if (!list.length) {
            panel.innerHTML = '<div class="lj-search-status">No results for ' + escapeHtml(query.type === 'regex' ? '/' + query.pattern + '/' : query.query) + '</div>';
            panel.hidden = false;
            return;
        }
        list.forEach((hit, i) => {
            const d = hit.doc;
            const el = document.createElement('div');
            el.className = 'lj-hit';
            const markHtml = query.type === 'regex'
                ? escapeHtml(hit.snippet).replace(new RegExp('(' + escapeRegExp(escapeHtml(hit.matchText || '')) + ')', 'i'), '<mark>$1</mark>')
                : markSnippet(hit.snippet || d.snippet || '', query.query);
            el.innerHTML =
                '<div class="lj-hit-title">' + escapeHtml(d.page_title) + (d.title && d.title !== d.page_title ? ' · ' + escapeHtml(d.title) : '') +
                (d.date ? ' <span class="lj-hit-date">' + escapeHtml(d.date) + '</span>' : '') + '</div>' +
                '<div class="lj-hit-snippet">' + markHtml + '</div>';
            el.addEventListener('click', () => openHit(hit));
            panel.appendChild(el);
        });
        panel.hidden = false;
        setSelected(0);
    }

    function setSelected(i) {
        if (!hits.length) return;
        selected = (i + hits.length) % hits.length;
        [...panel.children].forEach((el, j) => el.classList.toggle('selected', j === selected));
        const el = panel.children[selected];
        if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
    }

    async function doSearch() {
        const q = input.value.trim();
        if (!q) return;
        const scope = document.querySelector('input[name="lj-search-scope"]:checked').value;
        closeSemanticResults();
        panel.innerHTML = '<div class="lj-search-status">Searching…</div>';
        panel.hidden = false;
        try {
            const { hits: list, query } = await runQuery(q, scope);
            renderPanel(list, query);
        } catch (err) {
            console.error('Search failed:', err);
            panel.innerHTML = '<div class="lj-search-status">Search failed: ' + escapeHtml(String(err.message || err)) + '</div>';
            panel.hidden = false;
        }
    }

    // ---- meaning search (Jev, any page) ----
    // The current page's own chunks are scored by Jev (TypeSafe System One) through
    // the site's Vercel endpoint (api/semantic.js) — the API key stays server-side.
    // "fast" ranks a BM25 shortlist (~1 s, ~$0.001/search); "whole page" scores
    // every post on the page (~8 s, ~$0.08/search, rate limited server-side).
    // Both return a probability per post plus the sentence that answers the
    // query, which is what gets highlighted in the page. The page name travels
    // with the request; a page with no chunks in search-index.json returns nothing.
    const SEMANTIC_DEPLOYED = 'https://ljubomirj-github-io.vercel.app/api/semantic';
    // Where to POST: a localStorage override wins (handy to point the page at any
    // backend), then the current origin when served locally (scripts/dev-server.js
    // serves both the site and api/), then the deployed Vercel endpoint. Plain
    // python http.server has no POST handler and answers 501, so the fallback is
    // what makes localhost:8000 work once the endpoint is deployed.
    function semanticEndpoints() {
        let override = null;
        try { override = localStorage.getItem('ljSemanticEndpoint'); } catch (e) { /* private mode */ }
        if (override) return [override];
        const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
        return local ? [location.origin + '/api/semantic', SEMANTIC_DEPLOYED] : [SEMANTIC_DEPLOYED];
    }
    const MAX_SEMANTIC_HITS = 25;
    let semanticWidget = null, semanticPanel = null, semanticInput = null;
    let semanticHits = [], semanticSelected = -1;

    function ensureFocusHighlightStyle() {
        if (document.getElementById('lj-focus-style')) return;
        const style = document.createElement('style');
        style.id = 'lj-focus-style';
        style.textContent = '::highlight(lj-focus){background:#d1ed98;color:#2c4228}';
        document.head.appendChild(style);
    }

    function clearFocusHighlight() {
        if (globalThis.CSS && CSS.highlights) CSS.highlights.delete('lj-focus');
    }

    function setFocusHighlight(range) {
        if (!globalThis.CSS || !CSS.highlights || !globalThis.Highlight || !range) return;
        ensureFocusHighlightStyle();
        clearFocusHighlight();
        CSS.highlights.set('lj-focus', new Highlight(range));
    }

    function closeSemanticResults() {
        if (semanticPanel) { semanticPanel.hidden = true; semanticPanel.innerHTML = ''; }
        semanticHits = []; semanticSelected = -1;
        clearFocusHighlight();
    }

    function renderSemantic(data) {
        const d = data.diag || {};
        const exists = typeof d.exists === 'number' ? ' · answers: ' + Math.round(d.exists * 100) + '%' : '';
        semanticPanel.innerHTML =
            '<div class="lj-search-status">' + escapeHtml(d.mode || '') + ' · ' + (d.requests || 0) + ' requests · ' +
            (d.inputTokens || 0).toLocaleString() + ' tokens · $' + (d.costUsd || 0) + ' · ' + (d.wallMs || 0) + 'ms' + exists + '</div>';
        const list = (data.ranked || []).slice(0, MAX_SEMANTIC_HITS);
        semanticHits = list;
        if (!list.length) {
            semanticPanel.innerHTML += '<div class="lj-search-status">Nothing found.</div>';
            semanticPanel.hidden = false;
            return;
        }
        list.forEach((hit, i) => {
            const el = document.createElement('div');
            el.className = 'lj-hit';
            const focus = hit.focus && hit.focus.text ? hit.focus.text : (hit.snippet || '');
            el.innerHTML =
                '<div class="lj-hit-title">' + hit.probability.toFixed(2) + ' · ' + escapeHtml(hit.title || '') +
                (hit.bm25Rank ? ' <span class="lj-hit-date">bm25 #' + hit.bm25Rank + '</span>' : '') + '</div>' +
                '<div class="lj-hit-snippet">' + escapeHtml(focus) + '</div>';
            el.addEventListener('click', () => openSemanticHit(hit));
            semanticPanel.appendChild(el);
        });
        semanticPanel.hidden = false;
        semanticSelected = 0;
        [...semanticPanel.querySelectorAll('.lj-hit')].forEach((el, j) => el.classList.toggle('selected', j === 0));
    }

    async function openSemanticHit(hit) {
        const focusText = (hit.focus && hit.focus.text) || '';
        let range = focusText ? locateByText(focusText) : null;
        if (!range && hit.snippet) range = locateByText(hit.snippet);
        if (!range && hit.anchor) {
            const el = document.getElementById(hit.anchor);
            if (el) flashElement(el);
        }
        // Close first: closeSemanticResults() clears the highlight, so the new
        // focus range must be registered after it.
        closeSemanticResults();
        if (range) setFocusHighlight(range);
    }

    async function semanticSearch() {
        const query = semanticInput.value.trim();
        if (!query) return;
        const mode = document.querySelector('input[name="lj-semantic-mode"]:checked').value;
        closeResults();
        semanticPanel.innerHTML = '<div class="lj-search-status">Searching' +
            (mode === 'exhaustive' ? ' every post on the page (slow, ~10s)…' : '…') + '</div>';
        semanticPanel.hidden = false;
        semanticInput.disabled = true;
        try {
            const endpoints = semanticEndpoints();
            let response = null;
            let data = null;
            let lastError = null;
            for (let i = 0; i < endpoints.length; i++) {
                try {
                    const attempt = await fetch(endpoints[i], {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ query, mode, page: currentPage() }),
                    });
                    const payload = await attempt.json().catch(() => ({}));
                    // 404/405/501 mean "this host has no API" (e.g. python
                    // http.server): fall through to the next endpoint. Anything
                    // else is a real answer, including errors worth showing.
                    if ([404, 405, 501].includes(attempt.status) && i + 1 < endpoints.length) {
                        lastError = new Error('no API at ' + endpoints[i] + ' (HTTP ' + attempt.status + ')');
                        continue;
                    }
                    response = attempt;
                    data = payload;
                    break;
                } catch (err) {
                    lastError = err;
                }
            }
            if (!response) throw lastError || new Error('no endpoint reachable');
            if (!response.ok) throw new Error(data.error || ('HTTP ' + response.status));
            renderSemantic(data);
        } catch (err) {
            const message = String(err.message || err);
            const hint = /501|no API at|Failed to fetch|NetworkError/.test(message)
                ? ' — a plain python http.server cannot proxy this: run "node scripts/dev-server.js --port=8001" or deploy api/semantic.js'
                : '';
            semanticPanel.innerHTML = '<div class="lj-search-status">Meaning search failed: ' + escapeHtml(message + hint) + '</div>';
            semanticPanel.hidden = false;
        } finally {
            semanticInput.disabled = false;
            semanticInput.focus();
        }
    }

    function injectSemanticWidget(row) {
        semanticWidget = document.createElement('div');
        semanticWidget.id = 'lj-semantic';
        semanticWidget.className = 'lj-search';
        semanticWidget.innerHTML =
            '<button id="lj-semantic-btn" type="button">Meaning search</button>' +
            '<input id="lj-semantic-input" type="text" placeholder="describe what you mean…" aria-label="Meaning search">' +
            '<div class="lj-search-options">' +
            '<label><input type="radio" name="lj-semantic-mode" value="bm25" checked> fast</label>' +
            '<label><input type="radio" name="lj-semantic-mode" value="exhaustive"> whole page (~10s)</label>' +
            '</div>';

        semanticPanel = document.createElement('div');
        semanticPanel.id = 'lj-semantic-results';
        semanticPanel.hidden = true;

        const wrapper = document.createElement('div');
        wrapper.className = 'lj-semantic-row';
        wrapper.appendChild(semanticWidget);
        wrapper.appendChild(semanticPanel);
        row.appendChild(wrapper);

        semanticInput = semanticWidget.querySelector('#lj-semantic-input');
        semanticWidget.querySelector('#lj-semantic-btn').addEventListener('click', semanticSearch);
        semanticInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') semanticSearch();
            else if (e.key === 'Escape') { closeSemanticResults(); semanticInput.blur(); }
        });
        semanticPanel.addEventListener('keydown', (e) => {
            if (!semanticHits.length) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                semanticSelected = (semanticSelected + (e.key === 'ArrowDown' ? 1 : -1) + semanticHits.length) % semanticHits.length;
                [...semanticPanel.querySelectorAll('.lj-hit')].forEach((el, j) => el.classList.toggle('selected', j === semanticSelected));
            } else if (e.key === 'Enter' && semanticSelected >= 0) {
                e.preventDefault();
                openSemanticHit(semanticHits[semanticSelected]);
            }
        });
        document.addEventListener('click', (e) => {
            if (!semanticPanel.hidden && !semanticPanel.contains(e.target) && !semanticWidget.contains(e.target)) closeSemanticResults();
        });
    }

    function injectWidget() {
        const widget = document.createElement('div');
        widget.id = 'lj-search';
        widget.className = 'lj-search';
        widget.innerHTML =
            '<button id="lj-search-btn" type="button">Search</button>' +
            '<input id="lj-search-input" type="text" placeholder="search…  /regex/ for exact" aria-label="Search">' +
            '<div class="lj-search-options">' +
            '<label><input type="radio" name="lj-search-scope" value="page"> this page</label>' +
            '<label><input type="radio" name="lj-search-scope" value="site" checked> site</label>' +
            '</div>';

        panel = document.createElement('div');
        panel.id = 'lj-search-results';
        panel.hidden = true;

        const row = document.createElement('div');
        row.className = 'lj-footer-row';
        row.appendChild(widget);
        row.appendChild(panel);

        // A page may nominate a top anchor (`#lj-search-top`); the long archive does, so the
        // widgets are not buried under ten thousand posts. Otherwise the LJ HPD signature <p>
        // (now an HTML comment, internal accounting) anchors the row; matched via innerHTML.
        const topAnchor = document.getElementById('lj-search-top');
        let footerP = null;
        if (!topAnchor) {
            const ps = document.querySelectorAll('p');
            for (let i = ps.length - 1; i >= 0; i--) {
                if (/LJ HPD/.test(ps[i].innerHTML)) { footerP = ps[i]; break; }
            }
        }
        if (topAnchor) {
            topAnchor.appendChild(row);
            row.classList.add('lj-search-top');
        } else if (footerP) {
            footerP.parentNode.insertBefore(row, footerP);
            row.appendChild(footerP);
        } else {
            (document.getElementById('content') || document.body).appendChild(row);
        }

        input = widget.querySelector('#lj-search-input');
        widget.querySelector('#lj-search-btn').addEventListener('click', doSearch);
        input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') doSearch();
            else if (e.key === 'Escape') { closeResults(); input.blur(); }
        });
        panel.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setSelected(selected + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setSelected(selected - 1); }
            else if (e.key === 'Enter' && selected >= 0) { e.preventDefault(); openHit(hits[selected]); }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && !panel.hidden) closeResults();
        });
        // Click outside closes the panel.
        document.addEventListener('click', (e) => {
            if (!panel.hidden && !panel.contains(e.target) && !widget.contains(e.target)) closeResults();
        });

        injectSemanticWidget(row);
    }

    function init() {
        injectWidget();
        consumePending();
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
