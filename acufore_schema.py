"""Compile private Office sources to blank layouts. No Office automation or file writes."""
import hashlib
import json
import re
import sys
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from xml.etree import ElementTree as ET


def require(condition, detail):
    if not condition:
        raise ValueError(detail)


def normalized(text):
    return re.sub(r'\s+', '', text)


def sheet_check(archive, sheets):
    read = lambda file: ET.fromstring(archive.read(file))
    names = [s.get('name') for s in read('xl/workbook.xml').findall('.//{*}sheet')]
    require(names == [s['name'] for s in sheets], 'worksheet names')
    strings = [''.join(s.itertext()) for s in read('xl/sharedStrings.xml')] if 'xl/sharedStrings.xml' in archive.namelist() else []
    for n, sheet in enumerate(sheets, 1):
        root = read(f'xl/worksheets/sheet{n}.xml')
        cells = {}
        for c in root.iterfind('.//{*}c'):
            value = c.findtext('{*}v', '')
            if c.find('{*}f') is not None:
                value = '=' + c.findtext('{*}f')
            elif c.get('t') == 's':
                value = strings[int(value)]
            elif c.get('t') == 'inlineStr':
                value = ''.join(t.text or '' for t in c.iterfind('.//{*}t'))
            elif c.get('t') == 'b':
                value = str(value == '1')
            if value.strip():
                cells[c.get('r')] = value
        require(set(cells)==set(sheet['cells']), 'populated cells')
        require({m.get('ref') for m in root.iterfind('.//{*}mergeCell')} == set(sheet['merged_ranges']), 'merged ranges')
        for address, value in sheet['cells'].items():
            # Excel dates in the example rows are serials in the XML.
            raw = cells.get(address, '')
            if address[1:] == '6' and raw.isdigit() and re.match(r'\d{4}-\d\d-\d\d', str(value)):
                raw = (datetime(1899,12,30)+timedelta(days=int(raw))).date().isoformat()
            require(normalized(str(value)) == normalized(raw),
                    f'{sheet["name"]} {address} inconsistent')
        for rule in sheet['validations']:
            require(any(v.get('sqref') == rule['range'] and v.findtext('{*}formula1') == rule['formula1']
                        for v in root.iterfind('.//{*}dataValidation')), 'validation rule')


def field(key, label, hint='', choices=None, required=False):
    return dict(kind='field', key=key, label=label.strip(), hint=hint.strip(), choices=choices, required=required)


def note(text, heading=False):
    return dict(kind='heading' if heading else 'note', label=text.strip())


def table(key, labels, fixed=None, choices=None, hints=None):
    return dict(kind='table', key=key, columns=[str(x).strip() for x in labels],
                fixed=fixed, choices=choices or {}, hints=hints or [])


def word_layout(n, blocks):
    def text(i):
        return blocks[i]['text'].strip()
    def rows(i):
        return blocks[i]['rows']
    if n == 4:
        # Capture source instructions alongside the existing signed FRM-17 implementation.
        return [note(b['text']) for b in blocks if 'text' in b]
    if n == 12:
        yield_fields = [field('title', 'Project Management Plan', required=True), field('dated', 'Dated'), field('by', 'Drafted By')]
        for i in [4, 5, 6, *range(8, 102)]:
            if i == 39:
                yield_fields.append(table('t39', rows(i)[0], [[r[0]] for r in rows(i)[1:]]))
            elif 'rows' in blocks[i]:
                yield_fields.append(table(f't{i}', rows(i)[0]))
            elif i in [*range(10,19),20,21,22,*range(24,29),35,36,37,38,49,50,51,73,74,75,76,78,79,80,81,82,84,85,86,88,89,90]:
                yield_fields.append(field(f'f{i}', text(i)))
            else:
                yield_fields.append(note(text(i), i in [5,9,19,23,29,32,34,40,42,47,59,61,70,92]))
        return yield_fields
    if n in (16,17):
        parts = [field(f'f{i}',text(i),required=True) for i in range(1,5)] if n == 17 else []
        headings = [5,9,15,20] if n == 17 else [0,11]
        for start,end in zip(headings,headings[1:]+[len(blocks)]):
            parts.extend([note(text(start), True), table(f't{start}', ['Check','Result','Evidence / notes'],
                [[text(i)] for i in range(start+1,end)], {1:['Yes','No','N/A']})])
        return parts
    if n == 18:
        parts = [field('title','Feature / bug fix',required=True), field('overview',text(1),required=True)]
        for i in [3,7,11,15]:
            parts.append(note(text(i), True))
            labels = ['File', 'Function', 'Purpose', 'How It Works'] if i != 15 else ['File','Purpose','Key Points','HTML Sample']
            parts.extend(field(f'f{i}_{k}',label) for k,label in enumerate(labels))
        return parts + [field('result',text(20),required=True)]
    if n == 19:
        parts = [field('number','Document No.',required=True),field('rev','Revision No.',required=True)]
        for i in [3,6]:
            parts += [note(rows(i)[0][0],True),table(f't{i}',rows(i)[1],[[r[0]] for r in rows(i)[2:]])]
            if i == 3:
                parts.append(field('summary',text(4),required=True))
        return parts + [note(rows(7)[0][0],True),table('t7',rows(7)[1]),field('satisfaction',rows(8)[0][0]),
                        note(rows(9)[0][0],True),field('manager',rows(9)[0][1]),field('date',rows(9)[1][1])]
    required = {1:['3_0','3_1','5_0','5_1','9_0','15_0','15_1','15_2'],
                3:['3_0','3_1','3_4','5_0','5_1','5_3','13_0','19_0'],
                5:['3_0','3_2','3_3','3_4','13_0','13_1'],
                7:['3_0','3_1','3_2','3_3','5_0','5_1','5_7','13_0','15_1'],
                8:['3_0','3_1','3_2','3_4','5_0','5_1','15_0','15_2'],
                10:['3_0','3_1','3_2','3_3','8_0'],
                23:['20_0','20_1','20_4','20_7','22_0','22_5','25_0','25_4','27_4','34_2'],
                25:['20_0','20_1','20_2','20_3','20_5','25_0','37_0','37_1','37_2','37_7','37_8','44_0','44_1','44_2'],
                26:['20_0','20_1','20_3','28_0','28_1','28_2','28_3','28_4','29_0','29_1','31_0']}
    parts = []
    for i in range(17 if n >= 23 else 0, {23:37,25:45,26:39}.get(n,len(blocks))):
        if 'text' in blocks[i]:
            parts.append(note(text(i), bool(re.match(r'^\d+\. |Purpose and Use',text(i)))))
            continue
        r = rows(i)
        if (n,i) == (10,5):
            parts.append(table('t5',[r[0][0],'Rating',r[0][-1]],[[x[0]] for x in r[1:]],{1:r[0][1:4]}))
        elif (n,i) in [(7,9),(8,9),(25,28)]:
            choices = ['Pass','Fail'] if n == 7 else ['Yes','No','N/A'] if n == 8 else ['Yes','No']
            parts.append(table(f't{i}',r[0],[x[:2] for x in r[1:]],{2:choices}))
        elif (n,i)==(26,27):
            parts.append(table('t27',r[0],choices={3:['Pass','Fail']}))
        elif len(r[0]) > 2 or (n,i)==(23,30):
            parts.append(table(f't{i}',r[0]))
        else:
            for j,(label,hint) in enumerate(r):
                choices = hint.split(' / ') if hint in ['Yes / No','No / Yes','Yes / No / Not applicable','Pass / Fail','Pass / Fail / Not applicable',
                    'Approved / Approved with conditions / Deferred / Rejected','Passed / Failed — rollback invoked'] else None
                if (n,i,j) in [(23,22,0),(23,22,9),(23,27,4),(25,20,5),(25,37,2),(10,3,2)]:
                    choices = hint.split(' / ')
                if (n,i,j)==(1,15,2):
                    choices = ['Yes','No']
                parts.append(field(f'f{i}_{j}',label,hint,choices,f'{i}_{j}' in required[n]))
    return parts


def sheet_layout(n, sheets):
    parts = []
    for s, sheet in enumerate(sheets):
        cells = sheet['cells']
        def row(r):
            return [v for key,v in cells.items() if int(key[1:])==r]
        parts.append(dict(kind='sheet', label=sheet['name']))
        if n == 15 and s == 0:
            parts.extend([note(cells['A1']),note(cells['A2'],True)])
            for i in range(4,30):
                if 'A'+str(i) in cells:
                    parts.append(table(f't{i}',row(3),[row(i)[:2]],{2:['Y','N','NA'],3:['Y','N','NA']},[cells.get('E'+str(i),'')]))
                elif row(i):
                    parts.append(note(row(i)[0], True))
            for col,who in [('A','Prepared by'),('D','Checked by')]:
                parts.extend(field(f'f{col}{r}',who+' · '+cells[col+str(r)],cells.get(('B' if col=='A' else 'E')+str(r),'')) for r in range(30,33))
            continue
        parts.extend([note(row(1)[0], True),note(row(2)[0])])
        if n == 15:
            fixed, group = [], ''
            for r in range(6,1+max(int(k[1:]) for k in cells)):
                group = cells.get(f'B{r}',group)
                if cells.get(f'C{r}'):
                    fixed.append([group,cells[f'C{r}']])
            parts.append(table('task2',row(5),fixed,{2:['Yes','No']}))
        elif n == 21:
            for r in [5,6,7,8,9,10,12,24,25,26,27]:
                if r == 12:
                    parts.extend([note(cells['A12'],True),table('baseline',row(13),[[cells[f'A{i}']] for i in range(14,23)])])
                else:
                    parts.append(field(f'f{r}',cells[f'A{r}'],cells.get(f'B{r}',''),['Yes','No'] if r in [10,25] else None,True))
        elif n == 24 and s == 0:
            parts += [note(' · '.join(row(i))) for i in range(5,25) if row(i)]
        else:
            if n == 13:
                parts += [note(cells['A4'],True)] + [field(f'f{r}',cells[f'B{r}'],required=True) for r in range(9,13)]
            options = {}
            for rule in sheet['validations']:
                first,last = rule['range'].split(':')
                for col in range(ord(first[0]),ord(last[0])+1):
                    options[col-65] = rule['formula1'].strip('"').split(',')
            parts.append(table(f's{s}',row(14 if n==13 else 5),choices=options))
            if n == 24 and s == 4:
                parts.append(dict(kind='ratios',label=cells['A31'],other=cells['F31']))
            parts += [note(str(v)) for k,v in cells.items() if k.startswith('A') and int(k[1:]) >= (33 if n==24 else 20)]
    return parts


def compile_entry(base, doc):
    path = (base/doc['source']).resolve()
    require(path.is_relative_to(base) and path.suffix in ['.xlsx','.docx'], 'unsafe path')
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    require(doc['sha256']==digest, 'original checksum')
    n = int(doc['id'])
    code = doc['document_code']
    result = dict(id=doc['id'],code=code,kind=doc['kind'],digest=digest)
    with zipfile.ZipFile(path) as archive:
        if path.suffix == '.xlsx':
            sheets = doc['sheets']
            sheet_check(archive, sheets)
            header = sheets[1]['cells']['B3'] if n==15 else sheets[0]['cells']['A3']
            title = 'BAUMALIGHT Process Checklist' if n==15 else sheets[0]['cells']['A1']
            result['layout'] = sheet_layout(n,sheets)
        else:
            def extract(name):
                return ''.join(t.text or '' for t in ET.fromstring(archive.read('word/'+name+'.xml')).iter() if t.tag.endswith('}t'))
            header = extract('header1')
            title = header.split(code.replace('-','/'))[0].strip()
            body = normalized(extract('document'))
            blocks = doc['blocks']
            require(all(normalized(v) in body for b in blocks for row in b.get('rows',[[b.get('text','')]]) for v in row), 'Word content')
            if doc['kind']=='reference':
                cover = blocks[4]['rows']
                result.update(owner=cover[2][1],approvedBy=cover[3][3],reviewDue=cover[1][3])
            else:
                result['layout'] = word_layout(n,blocks)
    rev = re.search(r'Rev\s+([\d.]+)\s*\|\s*(?:Effective )?(\d+-\w+-\d+)',header)
    require(rev and code.replace('-','/') in header,'controlled header')
    result.update(title=title,revision=rev[1],effective=datetime.strptime(rev[2],'%d-%b-%Y').date().isoformat())
    if doc['kind']=='reference' or n in (23,25,26):
        details = doc['blocks'][4]['rows']
        require(details[0][1] == code.replace('-','/') and details[1][1] == rev[2] and
                details[0][3] == 'Rev '+rev[1], 'header and cover disagree')
    signoffs = {1:['f19_0'],3:['f19_1'],5:['f13_2'],7:['f15_0'],8:['f15_3'],10:['f8_1'],
                19:['manager','date'],21:['f26'],23:['f34_0','f34_1','f34_3','f36_13'],25:['f44_3'],26:['f38_7']}
    for part in result.get('layout',[]):
        if part.get('key') in signoffs.get(n,[]):
            part.update(signoff=True,required=False)
    return result


if __name__ == '__main__':
    folder = Path(sys.argv[1]).resolve()
    docs = json.loads((folder/'catalog.json').read_text(encoding='utf-8-sig'))['documents']
    entries = []
    for doc in docs:
        try:
            entries.append(compile_entry(folder,doc))
        except Exception as error:
            raise ValueError(f'{doc["id"]} failed verification: {error}') from error
    print(json.dumps(entries,ensure_ascii=False))
