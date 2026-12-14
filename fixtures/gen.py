import openpyxl, csv, json, docx
from openpyxl.styles import Font
from reportlab.lib.pagesizes import A4
from reportlab.platypus import SimpleDocTemplate, Table, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
from PIL import Image, ImageDraw
Y=['FY2023','FY2024','FY2025']
IS=[('Revenue',[1000,1120,1250]),('Cost of goods sold',[560,630,700]),('Operating expenses',[250,275,300]),('EBITDA',[190,215,250]),('Depreciation & amortisation',[40,45,50]),('EBIT',[150,170,200]),('Interest expense',[28,30,30]),('Income tax',[30,35,42.5]),('Net income',[92,105,127.5])]
BS=[('Cash and cash equivalents',[60,70,80]),('Trade receivables',[150,165,180]),('Inventory',[110,120,135]),('Trade payables',[95,105,115]),('Total debt',[380,390,400])]
def wbk(name,fn):
    wb=openpyxl.Workbook(); fn(wb); wb.save(name)
def grid(ws,r0,hdr,rows,fmt=None,scale=1):
    ws.cell(r0,1,'Line item')
    for j,y in enumerate(hdr): ws.cell(r0,2+j,y)
    for i,(l,v) in enumerate(rows):
        ws.cell(r0+1+i,1,l)
        for j,x in enumerate(v): ws.cell(r0+1+i,2+j,fmt(x*scale) if fmt else x*scale)
# 01 clean
def f(wb):
    ws=wb.active; ws.title='Financials'; ws['A1']='Acme Corp - financials (USD millions)'; grid(ws,3,Y,IS+BS)
wbk('01_clean.xlsx',f)
# 02 cover + thousands
def f(wb):
    c=wb.active; c.title='Cover'; c['B2']='Acme Corp board pack'; c['B4']='Prepared by finance'
    ws=wb.create_sheet('P&L'); ws['A1']='(USD in thousands)'; grid(ws,3,Y,IS+BS,scale=1000)
wbk('02_cover_thousands.xlsx',f)
# 03 text numbers, brackets, $ signs, commas
def f(wb):
    ws=wb.active; ws.title='Sheet1'; ws['A1']='All figures USD m'
    grid(ws,3,Y,[(l,v) for l,v in IS+BS],fmt=lambda x:(f'(${abs(x):,.1f})' if x<0 else f'${x:,.1f}'))
wbk('03_text_numbers.xlsx',f)
# 04 EU csv semicolon latin1 comma decimal
rows=[['Posten']+Y]+[[l]+[str(x).replace('.',',') for x in v] for l,v in IS[:0]]
labels={'Revenue':'Umsatzerlöse'}
with open('04_eu_semicolon.csv','w',encoding='latin-1',newline='') as fh:
    w=csv.writer(fh,delimiter=';'); w.writerow(['Line item']+Y)
    for l,v in IS+BS: w.writerow([l]+[f'{x:.1f}'.replace('.',',') if x!=int(x) else f'{int(x)}' for x in v])
# 05 Indian crore
def f(wb):
    ws=wb.active; ws.title='Standalone'; ws['A1']='Standalone results (Rs in crore)'; grid(ws,3,['FY23','FY24','FY25'],IS+BS)
wbk('05_india_crore.xlsx',f)
# 06 sheet per statement
def f(wb):
    a=wb.active; a.title='Income Statement'; grid(a,1,Y,IS); b=wb.create_sheet('Balance Sheet'); grid(b,1,Y,BS)
wbk('06_sheet_per_statement.xlsx',f)
# 07 different wording
W={'Revenue':'Net sales','Cost of goods sold':'Cost of materials consumed','Operating expenses':'Selling, general and administrative expenses','EBITDA':'EBITDA','Depreciation & amortisation':'Depreciation and amortization','EBIT':'Operating profit','Interest expense':'Finance costs','Income tax':'Provision for tax','Net income':'Profit after tax','Cash and cash equivalents':'Cash and cash equivalents','Trade receivables':'Trade receivables','Inventory':'Inventories','Trade payables':'Trade payables','Total debt':'Borrowings'}
def f(wb):
    ws=wb.active; ws.title='Results'; ws['A1']='USD m'; grid(ws,3,Y,[(W[l],v) for l,v in IS+BS])
wbk('07_other_wording.xlsx',f)
# 08 junk rows, notes, hidden row, merged title, blank rows
def f(wb):
    ws=wb.active; ws.title='Data'; ws.merge_cells('A1:E1'); ws['A1']='STRICTLY CONFIDENTIAL - Acme Corp management accounts'; ws['A2']='Currency: USD millions. Unaudited.'
    ws['A4']='Source: ERP extract 12/01'; grid(ws,6,Y,IS[:5]); ws.cell(12,1,'Note 1: restated for IFRS 16'); 
    grid(ws,14,Y,IS[5:]+BS); ws.row_dimensions[8].hidden=True
wbk('08_junk_hidden.xlsx',f)
# 09 TSV paste
with open('09_paste.tsv','w') as fh:
    fh.write('\t'.join(['']+Y)+'\n')
    for l,v in IS+BS: fh.write('\t'.join([l]+[str(x) for x in v])+'\n')
# 10 docx
d=docx.Document(); d.add_paragraph('Acme Corp - financial summary (USD millions)')
t=d.add_table(rows=1,cols=4); 
for i,h in enumerate(['Line item']+Y): t.rows[0].cells[i].text=h
for l,v in IS+BS:
    r=t.add_row().cells; r[0].text=l
    for i,x in enumerate(v): r[i+1].text=str(x)
d.save('10_table.docx')
# 11 pdf
st=getSampleStyleSheet(); doc=SimpleDocTemplate('11_table.pdf',pagesize=A4)
data=[['Line item']+Y]+[[l]+[str(x) for x in v] for l,v in IS+BS]
doc.build([Paragraph('Acme Corp - Financial summary (USD millions)',st['Title']),Spacer(1,12),Table(data)])
# 12 html
with open('12_table.html','w') as fh:
    fh.write('<html><body><h2>Acme (USD m)</h2><table><tr><th>Line item</th>'+''.join(f'<th>{y}</th>' for y in Y)+'</tr>')
    for l,v in IS+BS: fh.write('<tr><td>'+l+'</td>'+''.join(f'<td>{x}</td>' for x in v)+'</tr>')
    fh.write('</table></body></html>')
# 13 json
json.dump({'currency':'USD','unit':'millions','periods':Y,'lines':{l:v for l,v in IS+BS}},open('13_data.json','w'))
# 14 transposed
def f(wb):
    ws=wb.active; ws.title='T'; ws['A1']='USD m'
    ls=IS+BS; ws.cell(3,1,'Year')
    for j,(l,_) in enumerate(ls): ws.cell(3,2+j,l)
    for i,y in enumerate(Y):
        ws.cell(4+i,1,y)
        for j,(l,v) in enumerate(ls): ws.cell(4+i,2+j,v[i])
wbk('14_transposed.xlsx',f)
# 15 unrelated
def f(wb):
    ws=wb.active; ws['A1']='Team lunch budget'; ws['A2']='Pizza'; ws['B2']=45; ws['A3']='Drinks'; ws['B3']=20
wbk('15_unrelated.xlsx',f)
# 16 scanned pdf (image only)
im=Image.new('RGB',(600,800),'white'); ImageDraw.Draw(im).text((50,50),'Revenue 1250',fill='black'); im.save('16_scanned.pdf')
# 17 corrupted / empty
open('17_corrupt.xlsx','wb').write(b'PK\x03\x04garbage'); open('18_empty.csv','w').write('')
# 19 percent text and key facts
def f(wb):
    ws=wb.active; ws['A1']='Key assumptions'
    rows=[('Tax rate','25%'),('Interest rate','7.5%'),('Exit multiple','11.0x'),('WACC','9.5%'),('Terminal growth','2.5%')]
    for i,(a,b) in enumerate(rows): ws.cell(2+i,1,a); ws.cell(2+i,2,b)
wbk('19_key_facts.xlsx',f)
# 20 unit suffixes
def f(wb):
    ws=wb.active; ws['A1']='Summary'
    ws['B3']='FY2024'; ws['C3']='FY2025'
    for i,(l,a,b) in enumerate([('Revenue','$1.12bn','$1.25bn'),('EBITDA','$215m','$250m'),('Total debt','$390m','$400m'),('Cash','$70m','$80m')]):
        ws.cell(4+i,1,l); ws.cell(4+i,2,a); ws.cell(4+i,3,b)
wbk('20_unit_suffix.xlsx',f)
print('ok')
