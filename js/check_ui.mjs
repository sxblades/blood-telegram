// Unit checks for web/ui.mjs: entities to HTML, composer markdown to entities, labels.
import * as ui from '../web/ui.mjs';
const fails = []; const check = (name, ok) => { console.log((ok ? '  ok   ' : '  FAIL ') + name); if (!ok) fails.push(name); };

check('bold + link + escaping', ui.richText('hi <b> там', [{ type: 'bold', offset: 0, length: 2 }, { type: 'text_url', offset: 7, length: 3, url: 'https://x.org' }])
  === '<b>hi</b> &lt;b&gt; <a href="https://x.org" target="_blank" rel="noopener noreferrer">там</a>');
check('nested bold italic over a part', ui.richText('abcdef', [{ type: 'bold', offset: 0, length: 4 }, { type: 'italic', offset: 2, length: 4 }]) === '<b>ab</b><b><i>cd</i></b><i>ef</i>');
check('javascript: links are dropped', !ui.richText('x', [{ type: 'text_url', offset: 0, length: 1, url: 'javascript:alert(1)' }]).includes('<a'));
check('emoji offsets in UTF-16', ui.richText('😀 bold', [{ type: 'bold', offset: 3, length: 4 }]) === '😀 <b>bold</b>');
const md = ui.parseMarkdown('**жирный** и __курсив__, `код`, ||тайна|| и [ссылка](https://ex.org)');
check('markdown to text and entities', md.text === 'жирный и курсив, код, тайна и ссылка'
  && JSON.stringify(md.entities.map((e) => [e.type, e.offset, e.length])) === JSON.stringify([['bold', 0, 6], ['italic', 9, 6], ['code', 17, 3], ['spoiler', 22, 5], ['text_url', 30, 6]]) && md.entities[4].url === 'https://ex.org');
check('nested markdown', JSON.stringify(ui.parseMarkdown('**a __b__**').entities) === JSON.stringify([{ type: 'bold', offset: 0, length: 3 }, { type: 'italic', offset: 2, length: 1 }]));
check('pre with language', JSON.stringify(ui.parseMarkdown('```js\nx=1```')) === JSON.stringify({ text: 'x=1', entities: [{ type: 'pre', offset: 0, length: 3, url: 'js' }] }));
check('initials and colors', ui.initials('Ada Lovelace') === 'AL' && ui.initials('') === '?' && ui.avatarColor('42') === ui.avatarColor('49'));
check('sizes', ui.size(1536) === '2 KB' && ui.size(5 * 1048576) === '5.0 MB');
ui.setLang('en');
check('status text', ui.statusText({ kind: 'channel', broadcast: true, members: 5000 }).endsWith('subscribers') && ui.statusText({ kind: 'user', status: 'online' }) === 'online');
check('preview text', ui.previewText({ text: 'смотри', media: { type: 'photo' } }) === 'Photo, смотри' && ui.previewText({ service: 'joined' }) === 'joined');
console.log(fails.length ? 'UI FAIL' : 'UI OK'); process.exit(fails.length ? 1 : 0);
