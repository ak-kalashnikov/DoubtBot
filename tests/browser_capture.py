"""Optional integration check using installed Chromium + Playwright (not a runtime dependency)."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright

source=(Path(__file__).resolve().parents[1]/'extension/capture.js').read_text().replace('export function capturePage(', 'function capturePage(')
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page()
    page.set_content('''<main><h1>Bayes</h1><p id="target">Conditional probability <em>matters</em>.</p><pre><code>x = 1\nprint(x)</code></pre><form><p>form secret</p><input value="hidden field"></form><p style="display:none">hidden text</p><p>password=secret</p></main>''')
    page.evaluate("""()=>{const r=document.createRange();r.selectNodeContents(document.querySelector('#target'));getSelection().removeAllRanges();getSelection().addRange(r)}""")
    result=page.evaluate('()=>{const location={href:"https://study.example/article"};'+source+';return capturePage();}')
    assert result['anchor']['text']=='Conditional probability matters.'
    texts=[b['text'] for b in result['blocks']]
    assert 'x = 1\nprint(x)' in texts and len(texts)==3, texts
    assert not any('secret' in t or 'hidden' in t for t in texts)
    try:page.evaluate('()=>{const location={href:"https://study.example/account"};'+source+';return capturePage();}')
    except Exception as e:assert 'sensitive-page guard' in str(e)
    else:raise AssertionError('Sensitive page was not blocked')
    browser.close()
print('Chromium DOM integration: selection, semantic blocks, code whitespace, field/secret/hidden exclusion, sensitive route passed.')
