# Study material into pieces that know their page (1176). read.py pdf|docx|pptx <file> -> {"pages": n, "pieces": [{"place", "body"}]} or {"error": "..."}
import json, re, subprocess, sys, zipfile
import xml.etree.ElementTree as ET
kind, path = sys.argv[1:3]
SIZE, MOST = 1300, 3000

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
    pieces, pages = [], None
    if kind == 'pdf':
        r = subprocess.run(['pdftotext', '-enc', 'UTF-8', '-l', '1500', path, '-'], capture_output=True, timeout=60)
        if r.returncode: raise ValueError('locked' if b'ncorrect password' in r.stderr else 'broken')
        all_pages = r.stdout.decode('utf8', 'replace').split('\f')[:-1]; pages = len(all_pages)
        for n, text in enumerate(all_pages, 1): pieces += cut(text, f'Page {n}')
        if pages and sum(len(p['body']) for p in pieces) < 25 * pages: raise ValueError('scan')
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
    print(json.dumps({'pages': pages, 'pieces': pieces[:MOST]} if pieces else {'error': 'empty'}))
except subprocess.TimeoutExpired: print(json.dumps({'error': 'slow'}))
except Exception as e: print(json.dumps({'error': str(e) if str(e) in ('locked', 'scan', 'broken', 'big') else 'broken'}))
