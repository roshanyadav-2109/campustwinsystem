# Study material into pieces that know their page (1176). read.py pdf|docx|pptx|jpg|png <file> -> {"pages": n, "pieces": [{"place", "body"}], "look": [n]} or {"error": "..."}
# "look" (1178): pages or pictures whose words are not typed. read.py <kind> <file> <n> gives one of them for an AI to see: {"place", "text", "whole", "jpg"}
import base64, glob, io, json, os, re, subprocess, sys, tempfile, zipfile
import xml.etree.ElementTree as ET
kind, path = sys.argv[1:3]
one = int(sys.argv[3]) if len(sys.argv) > 3 else 0
SIZE, MOST, LOOKS = 1300, 3000, 150

def shrink(data):
    from PIL import Image, ImageOps
    Image.MAX_IMAGE_PIXELS = 60_000_000
    im = Image.open(io.BytesIO(data))
    if im.width * im.height > 60_000_000: raise ValueError('big')
    im = ImageOps.exif_transpose(im)
    if im.mode in ('RGBA', 'LA', 'P'): im = im.convert('RGBA'); w = Image.new('RGBA', im.size, 'white'); im = Image.alpha_composite(w, im)
    im = im.convert('RGB'); im.thumbnail((1700, 1700))
    for q in (85, 70, 50):
        b = io.BytesIO(); im.save(b, 'JPEG', quality=q)
        if b.tell() < 850_000: break
    return base64.b64encode(b.getvalue()).decode()

def drawn(texts):
    """Pages with something on them that is not a typed word: a picture, a drawing, a table's lines, handwriting."""
    import numpy as np
    from PIL import Image
    pages, few = len(texts), [n for n, t in enumerate(texts, 1) if len(re.findall(r'\w', t)) < 25]
    with tempfile.TemporaryDirectory() as d:
        try: subprocess.run(['pdftoppm', '-gray', '-r', '36', '-l', '400', path, d + '/p'], capture_output=True, timeout=45)
        except subprocess.TimeoutExpired: pass
        boxes, now = {}, 0
        r = subprocess.run(['pdftotext', '-bbox', '-enc', 'UTF-8', '-l', '400', path, '-'], capture_output=True, timeout=30)
        for m in re.finditer(r'<page |<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)"', r.stdout.decode('utf8', 'replace')):
            if m[1] is None: now += 1; boxes[now] = []
            else: boxes[now].append([float(x) / 2 for x in m.groups()])
        ink = {}
        for f in glob.glob(d + '/p-*.pgm'):
            n = int(re.search(r'-(\d+)\.pgm$', f)[1])
            try: a = np.asarray(Image.open(f), dtype=np.int16)
            except Exception: continue
            m = np.abs(a - int(np.median(a))) > 45
            for x0, y0, x1, y1 in boxes.get(n, []): m[max(0, int(y0) - 1):int(y1) + 2, max(0, int(x0) - 1):int(x1) + 2] = False
            ink[n] = m
        same = {}  # what every page has (a logo, a line under the head) is not a picture to read
        for m in ink.values(): same.setdefault(m.shape, []).append(m)
        for s, l in same.items(): same[s] = np.mean(l, axis=0) > .6 if len(l) > 4 else np.zeros(s, bool)
        seen = [n for n, m in ink.items() if (m & ~same[m.shape]).mean() > .004]
    return sorted(set(few) | set(seen))[:LOOKS]

def pictures(z):
    """The pictures of a Word or PowerPoint file, in order: (place, name inside the file). Small ones and ones used again and again are left out."""
    from PIL import Image
    R, B = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}', '{http://schemas.openxmlformats.org/drawingml/2006/main}blip'
    def links(name):
        a, b = name.rsplit('/', 1); rel = f'{a}/_rels/{b}.rels'
        return {x.get('Id'): os.path.normpath(f"{a}/{x.get('Target')}").replace(os.sep, '/') for x in part(z, rel) if x.get('TargetMode') != 'External'} if rel in z.namelist() else {}
    out = []
    if kind == 'pptx':
        for n, name in sorted((int(m[1]), n) for n in z.namelist() if (m := re.fullmatch(r'ppt/slides/slide(\d+)\.xml', n)))[:600]:
            l = links(name); out += [(f'Slide {n}', l.get(b.get(R + 'embed'))) for b in part(z, name).iter(B)]
    else:
        W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'; l, head = links('word/document.xml'), None
        for p in part(z, 'word/document.xml').iter(W + 'p'):
            line = ''.join(x.text or '' for x in p.iter(W + 't')).strip(); style = p.find(f'{W}pPr/{W}pStyle')
            if line and style is not None and re.match(r'(?i)heading|title', style.get(W + 'val') or ''): head = line[:60]
            out += [(head, l.get(b.get(R + 'embed'))) for b in p.iter(B)]
    names, good = [x for _, x in out], {}
    for x in set(names):
        try:
            w, h = Image.open(z.open(x)).size; good[x] = w >= 90 and h >= 60 and w * h >= 12000 and names.count(x) <= 3 and z.getinfo(x).file_size < 40_000_000
        except Exception: good[x] = False
    return list(dict.fromkeys(x for x in out if good[x[1]]))[:LOOKS]

def cut(text, place):
    text = re.sub(r'[\x00-\x08\x0b-\x1f\ufffd]', ' ', text)
    paras = [re.sub(r'[ \t\u00a0]+', ' ', p).strip() for p in re.split(r'\n\s*\n', text)]
    out, now = [], ''
    for p in filter(None, paras):
        while len(p) > SIZE:  # a long paragraph is cut at the end of a line or a sentence
            at = max(p.rfind(x, 300, SIZE) for x in ('\n', '. ', '? ', '\u0964 '))
            at = at + 1 if at > 0 else SIZE
            if now: out.append(now); now = ''
            out.append(p[:at].strip()); p = p[at:].strip()
        if now and len(now) + len(p) > SIZE: out.append(now); now = ''
        now = f'{now}\n{p}' if now else p
    if now: out.append(now)
    return [{'place': place, 'body': b} for b in out if len(re.findall(r'\w', b)) >= 12]

def part(z, name):
    i = z.getinfo(name)
    if i.file_size > 40_000_000: raise ValueError('big')
    data = z.read(name)
    if b'<!DOCTYPE' in data[:4000] or b'<!ENTITY' in data: raise ValueError('odd')
    return ET.fromstring(data)

def words(node, p, t):
    return '\n'.join(''.join(x.text or '' for x in a.iter(t)) for a in node.iter(p))

try:
    pieces, pages, look = [], None, []
    if one:
        if kind == 'pdf':
            r = subprocess.run(['pdftoppm', '-jpeg', '-jpegopt', 'quality=92', '-scale-to', '1700', '-f', str(one), '-l', str(one), path], capture_output=True, timeout=60)
            t = subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', '-f', str(one), '-l', str(one), path, '-'], capture_output=True, timeout=30)
            if not r.stdout: raise ValueError('broken')
            b = '' if one == 1 else subprocess.run(['pdftotext', '-layout', '-enc', 'UTF-8', '-f', str(one - 1), '-l', str(one - 1), path, '-'], capture_output=True, timeout=30).stdout.decode('utf8', 'replace').strip()[-900:]
            out = {'place': f'Page {one}', 'text': t.stdout.decode('utf8', 'replace').strip()[:8000], 'before': b, 'whole': True, 'jpg': shrink(r.stdout)}
        elif kind in ('jpg', 'png'): out = {'place': None, 'text': '', 'whole': False, 'jpg': shrink(open(path, 'rb').read())}
        else:
            z = zipfile.ZipFile(path); place, name = pictures(z)[one - 1]; out = {'place': place, 'text': '', 'whole': False, 'jpg': shrink(z.read(name))}
        print(json.dumps(out)); sys.exit()
    if kind in ('jpg', 'png'): pages, look = 1, [1]
    elif kind == 'pdf':
        r = subprocess.run(['pdftotext', '-enc', 'UTF-8', '-l', '1500', path, '-'], capture_output=True, timeout=60)
        if r.returncode: raise ValueError('locked' if b'ncorrect password' in r.stderr else 'broken')
        all_pages = r.stdout.decode('utf8', 'replace').split('\f')[:-1]; pages = len(all_pages)
        for n, text in enumerate(all_pages, 1): pieces += cut(text, f'Page {n}')
        look = drawn(all_pages)
    else:
        z = zipfile.ZipFile(path)
        if kind == 'pptx':
            A = '{http://schemas.openxmlformats.org/drawingml/2006/main}'
            names = sorted((int(m[1]), n) for n in z.namelist() if (m := re.fullmatch(r'ppt/slides/slide(\d+)\.xml', n))); pages = len(names)
            for n, name in names[:600]: pieces += cut(words(part(z, name), A + 'p', A + 't'), f'Slide {n}')
        else:
            W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
            head, text = None, []
            for p in part(z, 'word/document.xml').iter(W + 'p'):
                line = ''.join(x.text or '' for x in p.iter(W + 't')).strip(); style = p.find(f'{W}pPr/{W}pStyle')
                if line and style is not None and re.match(r'(?i)heading|title', style.get(W + 'val') or ''): pieces += cut('\n\n'.join(text), head); head, text = line[:60], [line]
                elif line: text.append(line)
            pieces += cut('\n\n'.join(text), head)
        look = list(range(1, len(pictures(z)) + 1))
    print(json.dumps({'pages': pages, 'pieces': pieces[:MOST], 'look': look} if pieces or look else {'error': 'empty'}))
except subprocess.TimeoutExpired: print(json.dumps({'error': 'slow'}))
except Exception as e: print(json.dumps({'error': str(e) if str(e) in ('locked', 'broken', 'big') else 'broken'}))
