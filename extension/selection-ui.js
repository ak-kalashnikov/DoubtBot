(() => {
    if (globalThis.__doubtBotSelectionUI)
        return;
    globalThis.__doubtBotSelectionUI = true;
    const host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;z-index:2147483647;top:0;left:0;width:0;height:0';
    const shadow = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `:host{color-scheme:light dark} *{box-sizing:border-box} [hidden]{display:none!important} .surface{position:fixed; font:14px/1.45 system-ui,sans-serif;color:#17212f;background:#fff;border:1px solid #d8dee8;border-radius:12px;box-shadow:0 8px 28px #0003;max-width:calc(100vw - 16px)} .toolbar{display:flex;gap:4px;padding:4px} button{font:inherit;cursor:pointer;border:0;border-radius:7px;padding:7px 11px;background:#eef2f7;color:#17212f} button:hover{background:#dde6f4} button:focus-visible,textarea:focus-visible{outline:2px solid #2563eb;outline-offset:2px} .primary{background:#2359bb;color:white} .primary:hover{background:#19499e} .popup{width:360px;padding:12px;max-height:calc(100vh - 16px);overflow:auto} .head{display:flex;align-items:center;justify-content:space-between;font-weight:650} textarea{font:inherit;width:100%;min-height:78px;resize:vertical;padding:8px;border:1px solid #aeb8c7;border-radius:8px;background:#fff;color:#17212f;margin:10px 0 6px} .foot{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px} .popup select{font:inherit;max-width:100%;margin:4px 4px 4px 0;padding:5px;border:1px solid #aeb8c7;border-radius:6px;background:inherit;color:inherit}.popup p{margin:6px 0}.popup label{font-size:12px}button:disabled{opacity:.5;cursor:wait} .hint{font-size:12px;color:#536174;margin:5px 0} @media(prefers-color-scheme:dark){.surface,textarea{background:#20252d;color:#e9edf4;border-color:#525b69} button{background:#353e4b;color:#e9edf4} button:hover{background:#455163}.hint{color:#b8c2d2}}`;
    const bar = document.createElement('div');
    bar.className = 'surface toolbar';
    bar.hidden = true;
    const pop = document.createElement('section');
    pop.className = 'surface popup';
    pop.hidden = true;
    pop.setAttribute('aria-label', 'Doubt Bot quick question');
    const btn = (label, cls = '') => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.className = cls; return b; };
    const ask = btn('Ask', 'primary'), expand = btn('Side panel');
    bar.append(ask, expand);
    const head = document.createElement('div');
    head.className = 'head';
    const title = document.createElement('span');
    title.textContent = 'Doubt Bot';
    const close = btn('Close');
    head.append(title, close);
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.setAttribute('role', 'status');
    hint.textContent = 'Ask about the selected text.';
    const input = document.createElement('textarea');
    input.maxLength = 2000;
    input.placeholder = 'What do you want to understand?';
    input.setAttribute('aria-label', 'Question about selected text');
    const source = document.createElement('p');
    source.className = 'hint';
    source.style.cssText = 'border-left:3px solid #c99a27;padding-left:8px;max-height:60px;overflow:auto;white-space:pre-wrap';
    const threadView = document.createElement('div');
    threadView.setAttribute('aria-live', 'polite');
    threadView.style.cssText = 'max-height:220px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere';
    const branch = document.createElement('select');
    branch.setAttribute('aria-label', 'Conversation branch');
    branch.style.maxWidth = '100%';
    const provider = document.createElement('select');
    for (const value of ['mock', 'gemini']) {
        const o = document.createElement('option');
        o.value = value;
        o.textContent = value === 'mock' ? 'Mock' : 'Gemini';
        provider.append(o);
    }
    const preview = document.createElement('pre');
    preview.hidden = true;
    preview.style.cssText = 'max-height:160px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere';
    const review = btn('Review', 'primary'), confirmSend = btn('Confirm & send', 'primary');
    confirmSend.hidden = true;
    const foot = document.createElement('div');
    foot.className = 'foot';
    const send = btn('Continue in side panel');
    foot.append(send, review, confirmSend);
    pop.append(head, source, hint, branch, threadView, provider, input, preview, foot);
    shadow.append(style, bar, pop);
    document.documentElement.append(host);
    let range = null, anchorRect = null, timer = null, parent = null, reviewId = null, epoch = 0, busy = false, records = [], expectedText = '', hoverTimer = null, hovered = null, suppressed = null;
    const rpc = async (type, fields = {}) => { const r = await chrome.runtime.sendMessage({ type, ...fields }); if (!r?.ok)
        throw Error(r?.error || 'Extension request failed.'); return r; };
    function restore() { if (!range || !range.startContainer.isConnected || !range.endContainer.isConnected || range.toString().trim() !== expectedText)
        throw Error('Selection changed. Select text again.'); const s = getSelection(); s.removeAllRanges(); s.addRange(range); }
    function setBusy(v) { busy = v; for (const el of [input, provider, branch, review, confirmSend, send])
        el.disabled = v; }
    function invalidate() { reviewId = null; preview.hidden = true; confirmSend.hidden = true; review.hidden = false; }
    function renderThread(r) { parent = r.parent; threadView.replaceChildren(); for (const n of r.thread || []) {
        const q = document.createElement('p');
        q.textContent = 'You: ' + n.question;
        q.style.fontWeight = '600';
        const a = document.createElement('p');
        a.textContent = n.answer;
        threadView.append(q, a);
    } threadView.scrollTop = threadView.scrollHeight; }
    function options(r) { branch.replaceChildren(); const root = document.createElement('option'); root.value = ''; root.textContent = 'New root question'; branch.append(root); for (const n of r.options || []) {
        const o = document.createElement('option');
        o.value = n.id;
        o.textContent = n.question.slice(0, 90);
        branch.append(o);
    } branch.value = r.parent || ''; }
    function locate(a) { let el; try {
        el = document.querySelector(a.selector);
    }
    catch {
        return null;
    } if (!el)
        return null; const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let text = '', parts = [], n; while ((n = walker.nextNode())) {
        parts.push({ n, start: text.length });
        text += n.nodeValue;
    } const i = text.indexOf(a.text); if (i < 0 || text.indexOf(a.text, i + 1) >= 0)
        return null; const end = i + a.text.length; const first = parts.find(p => p.start + p.n.length > i), last = parts.find(p => p.start + p.n.length >= end); if (!first || !last)
        return null; const r = document.createRange(); r.setStart(first.n, i - first.start); r.setEnd(last.n, end - last.start); return r; }
    async function refreshAnchors() { try {
        const r = await rpc('db-anchors');
        records = r.anchors.map(a => ({ ...a, range: locate(a) })).filter(a => a.range);
    }
    catch {
        records = [];
    } if (globalThis.CSS?.highlights && globalThis.Highlight)
        CSS.highlights.set('doubtbot-discussed', new Highlight(...records.map(a => a.range))); }
    chrome.runtime.onMessage?.addListener(msg => { if (msg?.type === 'db-refresh-anchors')
        refreshAnchors(); });
    const markerStyle = document.createElement('style');
    markerStyle.textContent = '::highlight(doubtbot-discussed){background-color:#eab30835;text-decoration:underline dotted #b7791f;}';
    document.documentElement.append(markerStyle);
    async function resume(focus) { const e = epoch; setBusy(true); try {
        restore();
        const r = await rpc('db-resume', { expectedText });
        if (e !== epoch)
            return;
        if (focus === false && getSelection()?.toString().trim() === expectedText)
            getSelection().removeAllRanges();
        renderThread(r);
        options(r);
        hint.textContent = r.parent ? 'Continue this conversation or select a branch.' : 'Ask a short question about this text.';
        position(pop);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
        if (e === epoch && focus)
            input.focus();
    } }
    async function reviewQuestion() { if (busy || !input.value.trim())
        return; const e = epoch; setBusy(true); try {
        restore();
        const r = await rpc('db-review', { question: input.value, provider: provider.value, parent, expectedText });
        if (e !== epoch)
            return;
        reviewId = r.reviewId;
        preview.textContent = JSON.stringify(r.body, null, 2);
        preview.hidden = false;
        review.hidden = true;
        confirmSend.hidden = false;
        hint.textContent = 'Review the exact request before sending.';
        position(pop);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } }
    async function submit() { if (busy || !reviewId)
        return; const e = epoch, id = reviewId; invalidate(); setBusy(true); hint.textContent = 'Waiting for answer…'; try {
        const r = await rpc('db-confirm', { reviewId: id });
        await refreshAnchors();
        if (e !== epoch)
            return;
        renderThread(r);
        options(r);
        input.value = '';
        hint.textContent = 'Answer saved. Ask a follow-up or expand.';
        position(pop);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } }
    branch.addEventListener('change', async () => { invalidate(); if (busy)
        return; const e = epoch; setBusy(true); try {
        if (!branch.value) {
            renderThread({ parent: null, thread: [] });
            return;
        }
        restore();
        const r = await rpc('db-branch', { parent: branch.value, expectedText });
        if (e === epoch)
            renderThread(r);
    }
    catch (err) {
        if (e === epoch)
            hint.textContent = err.message;
    }
    finally {
        setBusy(false);
    } });
    for (const el of [input, provider])
        el.addEventListener('input', invalidate);
    review.addEventListener('click', reviewQuestion);
    confirmSend.addEventListener('click', submit);
    document.addEventListener('pointermove', e => { if (busy || e.buttons || !pop.hidden || !bar.hidden || e.composedPath().includes(host))
        return; const hit = records.find(a => a.range.startContainer.isConnected && a.range.toString() === a.text && Array.from(a.range.getClientRects()).some(r => e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom)); if (!hit)
        suppressed = null; if (hit === hovered)
        return; clearTimeout(hoverTimer); hovered = hit; if (hit && hit !== suppressed)
        hoverTimer = setTimeout(() => { if (!pop.hidden || !bar.hidden || hovered !== hit)
            return; range = hit.range.cloneRange(); expectedText = hit.text; anchorRect = range.getBoundingClientRect(); openQuestion(false); }, 450); });
    window.addEventListener('focus', refreshAnchors);
    refreshAnchors();
    const hide = () => { epoch++; clearTimeout(timer); if (range && getSelection()?.toString().trim() === expectedText)
        getSelection().removeAllRanges(); suppressed = hovered; clearTimeout(hoverTimer); invalidate(); bar.hidden = true; pop.hidden = true; range = null; anchorRect = null; parent = null; };
    function position(el) { if (!anchorRect)
        return; const w = el.offsetWidth, h = el.offsetHeight; el.style.left = Math.max(8, Math.min(anchorRect.left, innerWidth - w - 8)) + 'px'; const below = anchorRect.bottom + 8; el.style.top = Math.max(8, Math.min(below + h <= innerHeight ? below : anchorRect.top - h - 8, innerHeight - h - 8)) + 'px'; }
    function inspect() {
        if (!pop.hidden)
            return;
        const s = getSelection();
        if (!s || s.isCollapsed || s.rangeCount !== 1 || !s.toString().trim()) {
            bar.hidden = true;
            range = null;
            anchorRect = null;
            return;
        }
        const r = s.getRangeAt(0);
        const el = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement;
        const denied = 'form,input,textarea,select,button,[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="dialog"],dialog,[hidden],[inert],[aria-hidden="true"]';
        if (!el || el.closest(denied) || [...el.querySelectorAll(denied)].some(x => r.intersectsNode(x)) || document.querySelector('input[type=password],input[autocomplete^="cc-"]')) {
            hide();
            return;
        }
        const rect = r.getBoundingClientRect();
        if (!rect.width && !rect.height) {
            hide();
            return;
        }
        range = r.cloneRange();
        expectedText = s.toString().trim();
        anchorRect = rect;
        bar.hidden = false;
        position(bar);
    }
    function schedule() { clearTimeout(timer); timer = setTimeout(inspect, 90); }
    function openQuestion(focus = true) { if (!range || busy)
        return; epoch++; invalidate(); input.value = ''; source.textContent = expectedText; renderThread({ parent: null, thread: [] }); options({}); bar.hidden = true; pop.hidden = false; hint.textContent = 'Loading conversation…'; position(pop); resume(focus !== false); }
    async function handoff(draft) {
        if (busy)
            return;
        try {
            restore();
        }
        catch (e) {
            hint.textContent = e.message;
            return;
        }
        send.disabled = true;
        expand.disabled = true;
        try {
            const result = await chrome.runtime.sendMessage({ type: 'doubtbot-selection', draft, parent });
            if (!result?.ok)
                throw Error(result?.error || 'Could not open side panel.');
            hide();
            input.value = '';
        }
        catch (e) {
            bar.hidden = true;
            pop.hidden = false;
            hint.textContent = String(e.message || e);
            position(pop);
        }
        finally {
            send.disabled = false;
            expand.disabled = false;
        }
    }
    bar.addEventListener('pointerdown', e => e.preventDefault());
    ask.addEventListener('click', openQuestion);
    expand.addEventListener('click', () => handoff(''));
    send.addEventListener('click', () => handoff(input.value.trim()));
    close.addEventListener('click', hide);
    input.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        reviewQuestion();
    } });
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('pointerup', e => { if (!e.composedPath().includes(host))
        schedule(); });
    document.addEventListener('pointerdown', e => { if (!e.composedPath().includes(host))
        hide(); }, true);
    document.addEventListener('keydown', e => { if (e.key === 'Escape')
        hide(); });
    window.addEventListener('scroll', e => { if (e.composedPath().includes(host))
        return; if (pop.hidden) {
        bar.hidden = true;
        clearTimeout(hoverTimer);
    }
    else if (range) {
        anchorRect = range.getBoundingClientRect();
        position(pop);
    } }, true);
    window.addEventListener('resize', () => { if (range) {
        anchorRect = range.getBoundingClientRect();
        position(pop.hidden ? bar : pop);
    } });
    inspect();
})();
