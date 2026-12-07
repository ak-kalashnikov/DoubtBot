/** Side-panel controller. The selected node identifies the active branch. */
import {requestAnswer, pageKey as makePageKey, pageIdentity, sameAnchor, appendAnswer, readTree} from './conversation.js';
import {lineage, buildPayload, resolveAnchor} from './model.js';

const $ = id => document.getElementById(id);
const session = chrome.storage.session;
const local = chrome.storage.local;
let tab = null;
let pageKey = null;
let snapshot = null;
let nodes = {};
let revision;
let parent = null;
let previousAnchor = null;
let pending = null;
let busy = false;
let generation = 0;
let lastDraft = null;
let provider = 'gemini';
let anchorEditorMode = false;

function status(message, state = 'idle') {
    $('status').textContent = message;
    $('statusBar').dataset.state = state;
    if (state === 'error') {
        $('errorMessage').textContent = message;
        $('errorWindow').hidden = false;
    }
}

function report(error) {
    status(String(error.message || error), 'error');
}

function invalidate() {
    pending = null;
    $('consent').close();
}

function controls() {
    const canAsk = Boolean(pageKey && (parent || snapshot));
    const hasQuestion = Boolean($('question').value.trim());
    for (const id of ['question', 'review', 'askDirect']) {
        $(id).disabled = busy || !canAsk || (id !== 'question' && !hasQuestion);
    }
    for (const id of ['capture', 'modelChoice', 'unsaved', 'clearAll', 'home']) {
        $(id).disabled = busy;
    }
    $('clear').disabled = busy || !pageKey;
    $('anchor').disabled = busy || !snapshot;
    $('nearby').disabled = busy || !snapshot;
    $('anchorContinue').disabled = busy || !chosen();
    $('send').disabled = busy || !pending?.body.context.question.trim();
}

function chosen() {
    if ($('anchor').value === '__previous_anchor__') return previousAnchor;
    return [snapshot?.anchor, ...(snapshot?.blocks || [])]
        .find(block => block?.id === $('anchor').value) || null;
}

function updateQuote() {
    $('quote').textContent = chosen()?.text || '';
    controls();
}

function populateAnchors(preferred = '') {
    const select = $('anchor');
    select.replaceChildren();
    if (previousAnchor && snapshot) {
        select.add(new Option('Same anchor — ' + previousAnchor.text.slice(0, 80), '__previous_anchor__'));
    }
    for (const b of [snapshot?.anchor, ...(snapshot?.blocks || [])].filter(Boolean)) {
        select.add(new Option(b.kind + ': ' + b.text.slice(0, 100), b.id));
    }
    if ([...select.options].some(option => option.value === preferred)) select.value = preferred;
    updateQuote();
}

function renderWebsite() {
    $('page').replaceChildren();
    if (!tab?.url || !/^https?:/.test(tab.url)) return;
    const website = document.createElement('a');
    website.href = tab.url;
    website.textContent = '↗';
    website.title = 'Open ' + new URL(tab.url).hostname;
    website.setAttribute('aria-label', website.title);
    website.target = '_blank';
    website.rel = 'noopener noreferrer';
    website.className = 'website-button';
    if (tab.favIconUrl) {
        const image = document.createElement('img');
        image.alt = '';
        image.onload = () => website.replaceChildren(image);
        image.src = tab.favIconUrl;
    }
    $('page').append(website);
}

// Restore saved trees independently of capture availability. Only new roots need capture.
async function load() {
    const g = ++generation;
    invalidate();
    $('anchorPicker').close();
    const [current] = await chrome.tabs.query({active: true, currentWindow: true});
    const captureKey = 'capture:' + current?.id;
    const settings = await session.get([captureKey, 'dbUnsavedSession']);
    const supported = Boolean(current?.url && !current.incognito && /^https?:/.test(current.url));
    const key = supported ? await makePageKey(current.url) : null;
    const data = key ? (await readTree(key)).data : {nodes: {}, parent: null};
    if (g !== generation) return;

    const samePage = key === pageKey && current?.id === tab?.id;
    const selected = samePage ? $('anchor').value : '';
    if (!samePage) {
        previousAnchor = null;
        parent = null;
        $('question').value = '';
        $('nearby').checked = false;
    }
    tab = current;
    pageKey = key;
    nodes = data.nodes;
    revision = data.revision;
    if (!nodes[parent]) parent = null;
    $('unsaved').checked = Boolean(settings.dbUnsavedSession);
    const result = settings[captureKey];
    const valid = supported && result?.snapshot &&
        (result.identity || result.snapshot.url) === pageIdentity(current.url);
    snapshot = valid ? {...result.snapshot, identity: pageIdentity(current.url)} : null;

    const freshDraft = snapshot && result.request && result.request !== lastDraft && typeof result.draft === 'string';
    if (freshDraft) {
        lastDraft = result.request;
        $('question').value = result.draft;
        parent = nodes[result.resume] && sameAnchor(nodes[result.resume].anchor, snapshot.anchor)
            ? result.resume : null;
        previousAnchor = null;
        $('branchGraph').open = Boolean(parent);
    }
    populateAnchors(freshDraft && snapshot.anchor ? snapshot.anchor.id : selected);
    renderWebsite();
    $('blockCount').textContent = 'Blocks captured: ' + (snapshot?.blocks.length || 0);
    if (!supported) status('Open a supported reading webpage.');
    else if (snapshot || parent) status('Ready');
    else status(result?.error || (result?.pending ? 'Capturing…' : 'Capture to start a new branch.'));
    render();
}

const reload = () => load().catch(report);

// Conversation library and tree rendering.
function groupConversations() {
    const groups = new Map();
    for (const node of Object.values(nodes)) {
        const root = lineage(nodes, node.id)[0];
        if (!groups.has(root.id)) groups.set(root.id, []);
        groups.get(root.id).push(node);
    }
    return groups;
}

function renderNavigation() {
    const groups = groupConversations();
    const active = Boolean(parent);
    $('home').hidden = !active;
    $('libraryHeading').hidden = active;
    $('libraryHeading').textContent = $('unsaved').checked ? 'Temporary branches' : 'Previous branches';
    $('conversationList').hidden = active;
    $('conversationList').replaceChildren();
    $('question').placeholder = active ? 'Ask a follow-up...' : 'Start a new conversation branch...';
    if (active) return groups.get(lineage(nodes, parent)[0].id) || [];

    const newest = group => [...group].sort((a, b) => b.created.localeCompare(a.created))[0];
    const ordered = [...groups.entries()].map(([id, group]) => [id, newest(group)])
        .sort((a, b) => b[1].created.localeCompare(a[1].created));
    for (const [id, latest] of ordered) {
        const button = document.createElement('button');
        button.className = 'conversation-entry';
        const title = document.createElement('strong');
        title.textContent = nodes[id].question;
        button.title = title.textContent;
        button.append(title);
        button.disabled = busy;
        button.onclick = () => {
            parent = latest.id;
            previousAnchor = null;
            $('question').value = '';
            $('branchGraph').open = true;
            invalidate();
            render();
        };
        $('conversationList').append(button);
    }
    return [];
}

let tooltipTimer;
function removeTooltip() {
    clearTimeout(tooltipTimer);
    $('anchorTooltip')?.remove();
}

function attachReference(bubble, text) {
    const reference = document.createElement('div');
    reference.className = 'question-reference';
    reference.tabIndex = 0;
    reference.textContent = text;
    const closeSoon = () => { tooltipTimer = setTimeout(removeTooltip, 160); };
    const show = () => {
        removeTooltip();
        const tooltip = document.createElement('div');
        tooltip.id = 'anchorTooltip';
        tooltip.setAttribute('role', 'tooltip');
        tooltip.textContent = text;
        document.body.append(tooltip);
        const rect = reference.getBoundingClientRect();
        const below = window.innerHeight - rect.bottom - 14;
        const above = rect.top - 14;
        if (below >= above) {
            tooltip.style.maxHeight = Math.max(40, below) + 'px';
            tooltip.style.top = Math.max(8, rect.bottom + 6) + 'px';
        } else {
            tooltip.style.maxHeight = Math.max(40, above) + 'px';
            tooltip.style.bottom = Math.max(8, window.innerHeight - rect.top + 6) + 'px';
        }
        tooltip.onpointerenter = () => clearTimeout(tooltipTimer);
        tooltip.onpointerleave = closeSoon;
    };
    reference.onpointerenter = show;
    reference.onpointerleave = closeSoon;
    reference.onfocus = show;
    reference.onblur = closeSoon;
    bubble.append(reference);
}

function render() {
    removeTooltip();
    const group = renderNavigation();
    renderGraph(group);
    const thread = $('thread');
    thread.replaceChildren();
    for (const n of lineage(nodes, parent)) {
        const article = document.createElement('article');
        const bubble = document.createElement('div');
        bubble.className = 'user-question';
        if (!n.parent && n.anchor?.text) attachReference(bubble, n.anchor.text);
        const question = document.createElement('strong');
        question.textContent = n.question;
        bubble.append(question);
        const answer = document.createElement('div');
        answer.textContent = n.answer;
        article.append(bubble, answer);
        thread.append(article);
    }
    controls();
}

function renderGraph(all) {
    const container = $('tree');
    const preview = $('graphPreview');

    container.replaceChildren();
    preview.hidden = true;

    $('branchGraph').hidden = all.length === 0;
    $('graphTitle').textContent =
        `Branch graph (${all.length})`;

    if (!all.length) return;

    const active = new Set(
        lineage(nodes, parent).map(n => n.id)
    );

    const childrenByParent = new Map();
    for (const node of all) {
        if (!childrenByParent.has(node.parent)) childrenByParent.set(node.parent, []);
        childrenByParent.get(node.parent).push(node);
    }
    const positions = new Map();
    let column = 0;
    let maxDepth = 0;

    // Assign each node a position based on its descendants.
    function layout(node, depth) {
        const children = childrenByParent.get(node.id) || [];

        const childPositions = children.map(
            child => layout(child, depth + 1)
        );

        const x = childPositions.length
            ? childPositions.reduce((a, b) => a + b, 0)
                / childPositions.length
            : column++ * 140 + 70;

        positions.set(node.id, {
            x,
            y: depth * 75 + 25
        });

        maxDepth = Math.max(maxDepth, depth);
        return x;
    }

    all.filter(n => !n.parent).forEach(n => layout(n, 0));

    const canvas = document.createElement('div');
    canvas.className = 'graph-canvas';
    canvas.style.width = Math.max(140, column * 140) + 'px';
    canvas.style.height = (maxDepth * 75 + 55) + 'px';

    const ns = 'http://www.w3.org/2000/svg';
    const edges = document.createElementNS(ns, 'svg');
    edges.classList.add('graph-edges');

    // Draw parent-child connections.
    for (const n of all) {
        const a = positions.get(n.parent);
        const b = positions.get(n.id);

        if (!a || !b) continue;

        const line = document.createElementNS(ns, 'line');

        line.setAttribute('x1', a.x);
        line.setAttribute('y1', a.y);
        line.setAttribute('x2', b.x);
        line.setAttribute('y2', b.y);

        line.setAttribute(
            'stroke',
            active.has(n.id) ? '#22c55e' : '#888'
        );

        line.setAttribute('stroke-width', '2');
        edges.append(line);
    }

    canvas.append(edges);

    // Render clickable conversation nodes.
    for (const n of all) {
        const pos = positions.get(n.id);
        if (!pos) continue;

        const button = document.createElement('button');

        button.className = 'graph-node';
        button.textContent = n.question;
        button.style.left = pos.x + 'px';
        button.style.top = pos.y + 'px';

        button.dataset.active = String(active.has(n.id));
        button.setAttribute('aria-current', String(n.id === parent));
        button.setAttribute('aria-label', n.question);
        button.disabled = busy;

        button.onpointerenter = () => {
            preview.textContent =
                'Q: ' + n.question + '\n\nA: ' +
                n.answer.slice(0, 400);

            preview.hidden = false;
        };

        button.onpointerleave = () => {
            preview.hidden = true;
        };

        button.onclick = () => {
            parent = n.id;
            invalidate();
            render();
        };

        canvas.append(button);
    }

    container.append(canvas);
}


// Build and optionally review a request before crossing the native-host boundary.
function openAnchorPicker(openEditor) {
    if (!snapshot || !$('anchor').options.length) {
        status('Capture the webpage first.', 'error');
        return;
    }
    anchorEditorMode = openEditor;
    updateQuote();
    $('anchorPicker').showModal();
}

function prepareRequest(openEditor, anchorConfirmed = false) {
    const question = $('question').value.trim();
    if (busy || !question || !pageKey) return false;
    if (!parent && !anchorConfirmed) {
        openAnchorPicker(openEditor);
        return false;
    }
    const anchor = resolveAnchor(nodes, parent, chosen());
    if (!anchor || (!parent && !snapshot)) return false;
    const blocks = snapshot?.blocks || [];
    const i = blocks.findIndex(b => sameAnchor(b, anchor));
    const nearby = $('nearby').checked && i >= 0 ? [blocks[i - 1], blocks[i + 1]].filter(Boolean) : [];
    const body = buildPayload({provider, question, anchor, nearby, nodes, parent});
    pending = {
        body, anchor: {...anchor, pageUrl: pageIdentity(tab.url)},
        base: nodes, baseRevision: revision, parent, key: pageKey, generation
    };
    if (openEditor) {
        renderReview(pending);
        $('consent').showModal();
    }
    return true;
}

async function submit() {
    if (!pending || busy || !pending.body.context.question.trim()) return;
    const request = pending;
    invalidate();
    busy = true;
    render();
    status('Request in progress…', 'busy');
    try {
        if (generation !== request.generation) throw Error('Page changed; review again.');
        const result = await requestAnswer(request.body);
        if (generation !== request.generation) throw Error('Page changed; result discarded.');
        const next = await appendAnswer({...request, result, stillCurrent: async () => generation === request.generation});
        if (generation !== request.generation) return;
        nodes = next.nodes;
        revision = next.revision;
        parent = next.parent;
        previousAnchor = null;
        $('question').value = '';
        status('Answer received and saved.', 'ready');
    } catch (error) {
        report(error);
    } finally {
        busy = false;
        render();
    }
}

function renderReview(request) {
    const container = $('payload');
    const context = request.body.context;
    container.replaceChildren();

    function element(tag, text, target = container) {
        const el = document.createElement(tag);
        if (text) el.textContent = text;
        target.append(el);
        return el;
    }


    const question = $('reviewQuestionInput');
    question.value = context.question;
    $('send').disabled = !question.value.trim();

    question.oninput = () => {
        context.question = question.value.trim();
        $('question').value = question.value;
        $('send').disabled = !context.question;
    };

    // Keep the original source text and its provenance intact.
    if (context.anchor) {
        const card = element('div');
        card.className = 'context-card';
        element('strong', 'Selected text', card);
        element('p', context.anchor.text, card);
    }

    // Optional context can be inspected and excluded.
    function optional(title, field, empty, format) {
        const original = structuredClone(context[field]);
        const hasContent = original.length > 0;

        if (!hasContent) return;

        const card = element('div');
        card.className = 'context-card';

        const label = element('label', null, card);
        const toggle = element('input', null, label);
        toggle.type = 'checkbox';
        toggle.checked = true;
        toggle.disabled = !toggle.checked;

        label.append(' ' + title);

        const details = element('details', null, card);
        element('summary', 'View content', details);
        element('p', format(original) || 'No content', details);

        toggle.onchange = () => {
            context[field] = toggle.checked
                ? structuredClone(original)
                : empty;
            details.hidden = !toggle.checked;
        };
    }

    optional('Nearby text', 'nearby', [],
        items => items.map(b => b.text).join('\n\n'));

    optional('Previous Q&A', 'history', [],
        items => items.map(n =>
            'Q: ' + n.question + '\nA: ' + n.answer
        ).join('\n\n'));

}

// Provider availability is checked once per browser session.
async function checkProvider() {
    const light = $('providerHealth');

    if (provider === 'mock') {
        light.dataset.health = 'unknown';
        light.title = 'Mock mode: no API required.';
        return;
    }

    light.dataset.health = 'checking';

    const health = await navigator.locks.request(
        'doubtbot-provider-health',
        async () => {
            const {geminiHealth} = await session.get('geminiHealth');

            if (geminiHealth) return geminiHealth;

            let result;

            try {
                const response = await chrome.runtime.sendNativeMessage(
                    'com.doubtbot.backend',
                    {
                        message: 'provider-health',
                        provider: 'gemini'
                    }
                );

                result = {
                    ok: response?.ok === true,
                    error: response?.error
                };
            } catch (e) {
                result = {ok: false, error: e.message};
            }

            await session.set({geminiHealth: result});
            return result;
        }
    );

    if (provider !== 'gemini') return;

    light.dataset.health = health.ok ? 'online' : 'offline';
    light.title = health.ok
        ? 'Gemini available at session startup'
        : health.error || 'Gemini unavailable';
}


// Capture and storage operations.
async function capture() {
    if (busy) return;
    try {
        const target = tab;
        if (!target?.url || !target.id || target.incognito) throw Error('Open a supported reading webpage first.');
        const url = new URL(target.url);
        if (!['http:', 'https:'].includes(url.protocol)) throw Error('This page cannot be captured.');
        const granted = await chrome.permissions.request({origins: [url.protocol + '//' + url.hostname + '/*']});
        if (!granted) throw Error('Website access was not granted.');
        const result = await chrome.runtime.sendMessage({type: 'db-panel-capture', tabId: target.id, url: target.url});
        if (!result?.ok) throw Error(result?.error || 'Capture failed.');
        await load();
    } catch (error) { report(error); }
}

async function clearPage() {
    if (!pageKey || !confirm('Delete all conversations for this page?')) return;
    const savedKey = pageKey.replace('qa:unsaved:', 'qa:');
    const temporaryKey = savedKey.replace('qa:', 'qa:unsaved:');
    await navigator.locks.request('doubtbot-storage', async () => {
        await local.remove([savedKey, temporaryKey]);
        const empty = () => ({nodes: {}, parent: null, revision: crypto.randomUUID()});
        await session.set({[savedKey]: empty(), [temporaryKey]: empty()});
    });
    parent = null;
    previousAnchor = null;
    await load();
}

async function clearAll() {
    if (!confirm('Delete all extension Q&A, captures?')) return;
    await navigator.locks.request('doubtbot-storage', async () => {
        for (const storage of [local, session]) {
            const keys = Object.keys(await storage.get(null));
            await storage.remove(keys.filter(k => k.startsWith('qa:') || k.startsWith('capture:')));
        }
    });
    parent = null;
    previousAnchor = null;
    await load();
}

// Bind controls after all functions and state have been initialized.
$('dismissError').onclick = () => { $('errorWindow').hidden = true; };
$('home').onclick = () => {
    previousAnchor = parent ? resolveAnchor(nodes, parent, null) : null;
    parent = null;
    $('question').value = '';
    populateAnchors('__previous_anchor__');
    invalidate();
    render();
};
$('capture').onclick = capture;
$('clear').onclick = () => clearPage().catch(report);
$('clearAll').onclick = () => clearAll().catch(report);
$('anchor').onchange = updateQuote;
$('question').oninput = () => { invalidate(); controls(); };
$('review').onclick = () => prepareRequest(true);
$('askDirect').onclick = () => { if (prepareRequest(false)) submit(); };
$('anchorCancel').onclick = () => $('anchorPicker').close();
$('anchorContinue').onclick = () => {
    if (!chosen()) return;
    $('anchorPicker').close();
    if (prepareRequest(anchorEditorMode, true) && !anchorEditorMode) submit();
};
$('cancel').onclick = invalidate;
$('consent').addEventListener('cancel', event => { event.preventDefault(); invalidate(); });
$('send').onclick = submit;
$('modelChoice').onclick = () => {
    if (busy) return;
    provider = provider === 'gemini' ? 'mock' : 'gemini';
    $('modelChoice').textContent = provider === 'gemini' ? 'Gemini' : 'Mock';
    invalidate();
    checkProvider().catch(report);
};
$('unsaved').onchange = async () => {
    try {
        const enabled = $('unsaved').checked;
        await navigator.locks.request('doubtbot-storage', () => session.set({dbUnsavedSession: enabled}));
    } catch (error) { report(error); reload(); }
};
const settings = $('settingsMenu');
settings.onpointerenter = () => { settings.open = true; };
settings.onpointerleave = () => { settings.open = false; };
settings.querySelector('summary').onclick = event => { if (event.detail !== 0) event.preventDefault(); };

chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'session') return;
    if (changes.dbUnsavedSession || changes['capture:' + tab?.id] || (pageKey && changes[pageKey] && !busy)) reload();
});
chrome.tabs.onActivated.addListener(reload);
chrome.tabs.onUpdated.addListener((id, change) => {
    if (id === tab?.id && (change.url || change.status === 'complete')) reload();
});
window.addEventListener('resize', removeTooltip);
controls();
reload();
checkProvider().catch(report);
