/** Pure conversation-tree and request-payload operations. */
export function lineage(nodes, id) {
    const path = [];
    const seen = new Set();
    while (id) {
        if (seen.has(id) || !nodes[id]) throw Error('Invalid branch');
        seen.add(id);
        const node = nodes[id];
        path.push(node);
        id = node.parent;
    }
    return path.reverse();
}

export function newNode(parent, question, answer, anchor, memory, provider) {
    return {
        id: crypto.randomUUID(), parent: parent || null,
        question, answer, anchor, memory, provider,
        created: new Date().toISOString()
    };
}

// A follow-up inherits the original source, never a newly selected block.
export function resolveAnchor(nodes, parent, selectedAnchor) {
    if (!parent) return selectedAnchor;
    const root = lineage(nodes, parent)[0];
    if (!root?.anchor) throw Error('Conversation has no original anchor.');
    return root.anchor;
}

export function buildPayload({provider, question, anchor, nearby, nodes, parent}) {
    const source = resolveAnchor(nodes, parent, anchor);
    return {
        provider,
        context: {
            question,
            anchor: source ? {kind: source.kind, text: source.text.slice(0, 4000)} : null,
            nearby: nearby.map(b => ({kind: b.kind, text: b.text.slice(0, 2000)})),
            history: lineage(nodes, parent).slice(-4).map(n => ({
                question: n.question.slice(0, 2000),
                answer: n.answer.slice(0, 3500)
            })),
            // Reserved for V0 protocol compatibility; no learning memory is sent.
            memory: {}
        }
    };
}
