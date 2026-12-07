#!/usr/bin/env python3
"""Valida el Excel maestro y genera src/catalog-data.js. Sin dependencias externas."""
from pathlib import Path
from xml.etree import ElementTree as ET
from datetime import datetime, timedelta
import argparse, json, math, posixpath, re, zipfile, hashlib
ROOT=Path(__file__).resolve().parents[1]
MASTER=ROOT/"data/26_01_12_Productos_Empaques.xlsx"
OUT=ROOT/"src/catalog-data.js"
NS={"m":"http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
REL="{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
COLS={
"Productos":"producto_id nombre familia presentacion estado_default estados rechazo_pct evidencia_rechazo referencia fuente_url notas".split(),
"Empaques":"empaque_id nombre familia material capacidad_nominal_kg tara_kg largo_m ancho_m alto_m max_apilamiento retornable modelo_geometria evidencia_fisica fuente_url notas".split(),
"Producto_empaque":"producto_id estado empaque_id prioridad kg_sugerido kg_max_recomendado max_apilamiento mercado evidencia fuente_url notas".split(),
"Costos_empaques":"empaque_id fecha_consulta precio_COP precio_ref_min_COP precio_ref_max_COP usos lavado_COP reposicion_pct evidencia_precio fuente_base_url fuente_min_url fuente_max_url notas".split()
}
OPTIONAL={"notas","precio_ref_min_COP","precio_ref_max_COP","fuente_min_url","fuente_max_url"}
def need(condition,message):
    if not condition: raise ValueError(message)
def read_tables(path):
    with zipfile.ZipFile(path) as z:
        book=ET.fromstring(z.read("xl/workbook.xml"))
        links={x.attrib["Id"]:x.attrib["Target"] for x in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}
        strings=[]
        if "xl/sharedStrings.xml" in z.namelist():
            strings=["".join(t.text or "" for t in n.findall(".//m:t",NS)) for n in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si",NS)]
        result={}
        date1904=book.find("m:workbookPr",NS)
        epoch=datetime(1904,1,1) if date1904 is not None and date1904.get("date1904") in ("1","true") else datetime(1899,12,30)
        for sh in book.findall("m:sheets/m:sheet",NS):
            name=sh.attrib["name"]
            if name not in COLS: continue
            target=links[sh.attrib[REL+"id"]]
            loc=target.lstrip("/") if target.startswith("/") else posixpath.normpath(posixpath.join("xl",target))
            root=ET.fromstring(z.read(loc)); rows=[]
            for row in root.findall(".//m:sheetData/m:row",NS):
                cells={}
                for c in row.findall("m:c",NS):
                    idx=re.match(r"[A-Z]+",c.attrib["r"]).group()
                    t=c.get("t");v=c.findtext("m:v",None,NS)
                    if t=="inlineStr":value="".join(e.text or "" for e in c.findall(".//m:t",NS))
                    elif v is None:value=None
                    elif t=="s":value=strings[int(v)]
                    elif t=="b":value=bool(int(v))
                    elif t in ("str","e","d"):value=v
                    else:
                        try:value=float(v);value=int(value) if value.is_integer() else value
                        except ValueError:value=v
                    cells[idx]=(value,c.find("m:f",NS) is not None,t=="e")
                if cells:rows.append((int(row.get("r")),cells))
            need(rows and rows[0][0]==1,f"{name}: encabezados deben estar en fila 1")
            headers={col:str(v[0]).strip() for col,v in rows[0][1].items() if v[0] is not None}
            need(len(headers.values())==len(set(headers.values())),f"{name}: encabezados duplicados")
            need(set(COLS[name])<=set(headers.values()),f"{name}: faltan columnas {sorted(set(COLS[name])-set(headers.values()))}")
            data=[]
            for rn,cells in rows[1:]:
                active={h:cells.get(col,(None,False,False)) for col,h in headers.items() if h in COLS[name]}
                if all(v[0] in (None,"") and not v[1] and not v[2] for v in active.values()):continue
                entry={}
                for h,(v,formula,error) in active.items():
                    need(not formula and not error,f"{name} fila {rn}: {h} debe ser valor literal, no fórmula/error")
                    if isinstance(v,str):v=v.strip() or None
                    need(v is not None or h in OPTIONAL,f"{name} fila {rn}: falta {h}")
                    entry[h]=v
                if name=="Costos_empaques" and isinstance(entry["fecha_consulta"],(float,int)) and not isinstance(entry["fecha_consulta"],bool):
                    entry["fecha_consulta"]=(epoch+timedelta(days=entry["fecha_consulta"])).date().isoformat()
                data.append(entry)
            result[name]=data
        need(set(result)==set(COLS),"Faltan hojas obligatorias: "+str(sorted(set(COLS)-set(result))))
        return result
def build(t):
    p,e,r,c=(t[x] for x in COLS)
    def valid_id(x):return isinstance(x,str) and re.fullmatch(r"[a-z0-9_]+",x) is not None
    def indexed(rows,key,sheet):
        out={}
        for row in rows:
            i=row[key];need(valid_id(i) and i not in out,f"{sheet}: ID inválido o duplicado {i!r}")
            out[i]=row
        need(bool(out),f"{sheet}: catálogo vacío")
        return out
    def num(x,positive=False):return isinstance(x,(int,float)) and not isinstance(x,bool) and math.isfinite(x) and (x>0 if positive else x>=0)
    def integer(x):return isinstance(x,int) and not isinstance(x,bool)
    def url(x):return isinstance(x,str) and re.match(r"^https?://[^\s]+$",x) is not None
    P=indexed(p,"producto_id","Productos");E=indexed(e,"empaque_id","Empaques");C=indexed(c,"empaque_id","Costos_empaques")
    need("generic" not in P,"Productos: generic es un ID reservado")
    need(set(C)==set(E),"Cada empaque debe tener exactamente una fila de costos; faltan "+str(sorted(set(E)-set(C)))+"; sobran "+str(sorted(set(C)-set(E))))
    for x in p:
        i=x["producto_id"];states=x["estados"].split("|") if isinstance(x["estados"],str) else []
        need(bool(states) and all(valid_id(s) for s in states) and len(states)==len(set(states)) and x["estado_default"] in states,f"Productos {i}: estados inválidos")
        need(num(x["rechazo_pct"]) and x["rechazo_pct"]<100,f"Productos {i}: rechazo inválido")
        need(isinstance(x["nombre"],str) and url(x["fuente_url"]),f"Productos {i}: nombre o fuente inválida")
    for x in e:
        i=x["empaque_id"]
        if isinstance(x["retornable"],str):
            v=x["retornable"].lower()
            need(v in ("sí","si","no","true","false","verdadero","falso"),f"Empaques {i}: retornable debe ser verdadero/falso o sí/no")
            x["retornable"]=v in ("sí","si","true","verdadero")
        need(isinstance(x["retornable"],bool),f"Empaques {i}: retornable no booleano")
        for k in ("capacidad_nominal_kg","largo_m","ancho_m","alto_m","max_apilamiento"):
            need(num(x[k],True),f"Empaques {i}: {k} debe ser positivo")
        need(num(x["tara_kg"]) and integer(x["max_apilamiento"]),f"Empaques {i}: tara/apilamiento inválidos")
        need(x["modelo_geometria"] in ("rigido","flexible"),f"Empaques {i}: modelo_geometria debe ser rigido o flexible")
        need(isinstance(x["nombre"],str) and url(x["fuente_url"]),f"Empaques {i}: nombre o fuente inválida")
    for x in c:
        i=x["empaque_id"]
        for k in ("precio_COP","lavado_COP","reposicion_pct"):need(num(x[k]),f"Costos_empaques {i}: {k} inválido")
        need(integer(x["usos"]) and x["usos"]>=1 and x["reposicion_pct"]<=100,f"Costos_empaques {i}: usos/reposición inválidos")
        need(E[i]["retornable"] or (x["usos"]==1 and x["reposicion_pct"]==0),f"Costos_empaques {i}: desechable exige un uso y sin reposición")
        for k in ("precio_ref_min_COP","precio_ref_max_COP"):need(x[k] is None or num(x[k]),f"Costos_empaques {i}: {k} inválido")
        lo,hi=x["precio_ref_min_COP"],x["precio_ref_max_COP"]
        need(lo is None or hi is None or lo<=hi,f"Costos_empaques {i}: rango invertido")
        need(url(x["fuente_base_url"]),f"Costos_empaques {i}: falta URL base válida")
        for k in ("fuente_min_url","fuente_max_url"):need(x[k] is None or url(x[k]),f"Costos_empaques {i}: {k} inválida")
        try:x["fecha_consulta"]=datetime.fromisoformat(str(x["fecha_consulta"])).date().isoformat()
        except ValueError:raise ValueError(f"Costos_empaques {i}: fecha_consulta inválida")
    keys=set();ranks={}
    for x in r:
        pid,st,eid=(x[k] for k in ("producto_id","estado","empaque_id"));k=(pid,st,eid)
        need(pid in P and eid in E and st in P[pid]["estados"].split("|"),f"Producto_empaque: relación huérfana {k}")
        need(k not in keys,f"Producto_empaque: relación duplicada {k}");keys.add(k)
        rank=x["prioridad"];v=E[eid]
        need(integer(rank) and rank>=1 and num(x["kg_sugerido"],True) and num(x["kg_max_recomendado"],True) and 0<x["kg_sugerido"]<=x["kg_max_recomendado"]<=v["capacidad_nominal_kg"],f"Producto_empaque {k}: prioridad o kg incompatibles")
        need(integer(x["max_apilamiento"]) and 0<x["max_apilamiento"]<=v["max_apilamiento"],f"Producto_empaque {k}: apilamiento incompatible")
        need(url(x["fuente_url"]),f"Producto_empaque {k}: fuente inválida")
        ranks.setdefault((pid,st),[]).append(rank)
    for x in p:
        for st in x["estados"].split("|"):
            q=ranks.get((x["producto_id"],st),[])
            need(q.count(1)==1 and len(q)==len(set(q)),f"Producto_empaque: debe existir prioridad 1 única y no repetir prioridades: {x['producto_id']}/{st}")
    return {name:[{k:row.get(k) for k in cols} for row in t[name]] for name,cols in COLS.items()}
def generate(source=MASTER,out=OUT):
    source=Path(source);out=Path(out);data=build(read_tables(source))
    sha=hashlib.sha256(source.read_bytes()).hexdigest()
    out.parent.mkdir(parents=True,exist_ok=True)
    out.write_text("// Generado automáticamente desde el Excel maestro. No editar.\nexport const CATALOG = "+json.dumps(data,ensure_ascii=False,indent=2,allow_nan=False)+";\nexport const CATALOG_SOURCE_SHA256 = "+json.dumps(sha)+";\n",encoding="utf-8")
    print("Catálogo validado:",{k:len(v) for k,v in data.items()},"SHA256",sha)
    return data
if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source",nargs="?",type=Path,default=MASTER);parser.add_argument("output",nargs="?",type=Path,default=OUT)
    args=parser.parse_args()
    try:generate(args.source,args.output)
    except Exception as exc:raise SystemExit("ERROR CATÁLOGO: "+str(exc))
