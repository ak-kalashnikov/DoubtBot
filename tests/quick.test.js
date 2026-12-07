import test from 'node:test';
import assert from 'node:assert/strict';
const area=()=>{let state={};return {get:async k=>k===null?structuredClone(state):{[k]:structuredClone(state[k])},set:async x=>Object.assign(state,structuredClone(x)),remove:async k=>{delete state[k];},clear:async()=>{state={};}};};
const listeners=()=>({addListener(fn){this.fn=fn;}});
const session=area(),local=area(),onMessage=listeners();
let url='https://study.example/article?q=1',selected='Residual connection',calls=0;
globalThis.chrome={runtime:{id:'test-id',onMessage},storage:{session,local,onChanged:listeners()},action:{onClicked:listeners()},tabs:{get:async()=>({id:1,url,incognito:false}),onRemoved:listeners(),onUpdated:listeners(),query:async()=>[]},scripting:{executeScript:async ({args})=>[{result:args?.[0]?{url:new URL(url).origin+new URL(url).pathname}:{url:new URL(url).origin+new URL(url).pathname,anchor:{kind:'selection',text:selected,selector:'body > p:nth-child(1)'}}}]}};
Object.defineProperty(globalThis,'navigator',{value:{locks:{request:async (name,fn)=>fn()}},configurable:true});
chrome.runtime.sendNativeMessage = async (host, body) => {
    assert.equal(host, 'com.doubtbot.backend');
    assert.equal(body.provider, 'mock');
    assert.deepEqual(body.context.memory, {});
    calls++;

    return {
        answer: 'Output',
        memory: []
    };
};
const {pageKey,pageIdentity,readTree}=await import('../extension/conversation.js');await import('../extension/worker.js');
const send=(type,extra={})=>new Promise(resolve=>onMessage.fn({type,...extra},{id:'test-id',tab:{id:1},frameId:0,url},resolve));
const review=(question,parent=null)=>send('db-review',{question,parent,provider:'mock',expectedText:selected});
const confirm=r=>send('db-confirm',{reviewId:r.reviewId});
test('quick lifecycle, isolated anchors, branch restore, privacy and stale review',async()=>{

 const r=await review('First?');assert.equal(r.ok,true,r.error);assert.equal(calls,0);assert.equal(r.body.context.answer_style,'brief');assert.equal(r.body.context.anchor.text,selected);assert.equal(r.body.context.anchor.selector,undefined);
 const first=await confirm(r);assert.equal(first.ok,true,first.error);assert.equal(calls,1);
 assert.equal((await confirm(r)).ok,false);assert.equal(calls,1);
 const follow=await review('Follow?',first.parent);assert.equal(follow.body.context.history.length,1);const second=await confirm(follow);assert.equal(second.thread.length,2);
 const resumed=await send('db-resume',{expectedText:selected});assert.equal(resumed.parent,second.parent);assert.equal(calls,2);
 const sibling=await confirm(await review('Sibling?',first.parent));assert.deepEqual(sibling.thread.map(n=>n.question),['First?','Sibling?']);
 const root=await send('db-branch',{expectedText:selected,parent:first.parent});assert.equal(root.thread.length,1);
 selected='Other text';assert.equal((await send('db-resume',{expectedText:selected})).parent,null);assert.equal((await review('Wrong parent',first.parent)).ok,false);
 const anchors=await send('db-anchors');assert.equal(anchors.anchors.length,1);
 selected='Residual connection';const pending=await review('Stale?',first.parent);const key=await pageKey(url);await session.set({[key]:{nodes:{},parent:null,revision:'deleted'}});assert.equal((await confirm(pending)).ok,false);assert.equal(calls,3);
 assert.equal(Object.keys((await readTree(key)).data.nodes).length,0);
 url='https://study.example/article?q=2';assert.equal((await send('db-anchors')).anchors.length,0);
});
test('page identity keeps queries distinct, ignores normal section fragments',async()=>{assert.notEqual(await pageKey('https://x.test/a?q=1'),await pageKey('https://x.test/a?q=2'));assert.equal(await pageKey('https://x.test/a#section'),await pageKey('https://x.test/a'));assert.equal(pageIdentity('https://x.test/#/route'),'https://x.test/#/route');});
