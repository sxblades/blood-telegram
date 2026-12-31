# Lists the TL types that no hand-written code in tgproto/ names (neither the type nor any of its
# constructors) and that are not MTProto types. tlgen keeps them as raw bytes (lazy:), which takes
# their readers out of the core. Usage: python3 tools/lazy_types.py > tlgen/lazy.txt
import re, glob, sys
import os
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def camel(n):
    out, up = [], True
    for ch in n:
        if ch in '._': up = True; continue
        out.append(ch.upper() if up and ch.islower() else ch); up = False
    return ''.join(out)
types = {}  # abstract type -> [ctor names]
fn_section = False
mt = set()
for path, is_mt in [(root + '/schema/mtproto.tl', True), (root + '/schema/api.tl', False)]:
    fn_section = False
    for line in open(path):
        line = line.strip()
        if line.startswith('---functions---'): fn_section = True; continue
        if line.startswith('---types---'): fn_section = False; continue
        m = re.match(r'^([a-zA-Z0-9_.]+)#[0-9a-f]+ .*= ([A-Za-z0-9_.<>]+);', line)
        if not m or fn_section: continue
        ctor, res = m.group(1), m.group(2)
        if res in ('Bool', 'True') or '<' in res: continue
        types.setdefault(res, []).append(ctor)
        if is_mt: mt.add(res)
code = ''
for f in glob.glob(root + '/tgproto/*.blood'):
    code += open(f).read()
words = set(re.findall(r'[A-Za-z_][A-Za-z0-9_]*', code))
cands = []
for t, ctors in types.items():
    if t in mt: continue
    names = {camel(t)} | {camel(c) for c in ctors}
    if names & words: continue
    cands.append(t)
print(len(types), len(cands), file=sys.stderr)
print(','.join(sorted(cands)))
