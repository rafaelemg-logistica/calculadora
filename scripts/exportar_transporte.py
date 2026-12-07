#!/usr/bin/env python3
"""Importa maestros de transporte sin dependencias. El Excel manda cuando están ambos archivos."""
from pathlib import Path
import hashlib, json, math
import exportar_catalogo as reader
ROOT=Path(__file__).resolve().parents[1]
VEH=ROOT/'data/2026_12_05_Vehiculares_Rendimientos_V2_2.xlsx'
TOLL=ROOT/'data/Peajes_Colombia_2026_V8_1.xlsx'
OUT=ROOT/'src/transport-data.js'
GEO=ROOT/'assets/peajes-maestro.geojson'
KEYS=['plano','ondulado','montana','urbano','afirmado']
VC='vehiculo_id nombre familia energetico_id grupo_terreno_id ejes clase_peaje pbv_kg carga_operativa_ref_kg carga_util_kg largo_util_m ancho_util_m alto_util_m carroceria distancia_max_km permite_peajes activo precio_energia_id llanta_trasera_tipo llanta_trasera_medida fuente_id fuente_dimensiones_id'.split()
RC='vehiculo_id consumo_ref unidad_consumo evidencia fuente_id'.split()
UC='vehiculo_id inversion_chasis_cop inversion_carroceria_cop vida_meses factor_salarial soat_anual_cop horas_utiles_mes km_plan_anual velocidad_ref_kmh otros_fijos_mes_cop fuente_id'.split()
def require(ok,msg):
    if not ok: raise ValueError(msg)
def read(path,columns):
    old,optional=reader.COLS,reader.OPTIONAL
    try:
        reader.COLS=columns;reader.OPTIONAL=set(k for ks in columns.values() for k in ks)
        return reader.read_tables(path)
    finally:reader.COLS,reader.OPTIONAL=old,optional
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def indexed(rows,key):
    d={}
    for r in rows:
        k=r.get(key);require(isinstance(k,str) and k and k not in d,f'ID duplicado/inválido {key}={k!r}');d[k]=r
    return d
def number(x,positive=False):
    return type(x) in (int,float) and math.isfinite(x) and (x>0 if positive else x>=0)
def load_vehicles(path):
    d=read(path,{'Vehiculos':VC,'Rendimiento':RC,'Utilizacion':UC,'Economia':['parametro_id','valor'],'Terreno':['grupo_terreno_id']+['factor_'+k for k in KEYS],'Mezcla_terreno':['terreno_id','participacion'],'Fuentes':['fuente_id','referencia','url']})
    F=indexed(d.pop('Fuentes'),'fuente_id')
    for sheet in ('Vehiculos','Rendimiento','Utilizacion'):
        for r in d[sheet]:
            for k in ('fuente_id','fuente_dimensiones_id'):
                if k in r:require(r[k] in F,f'{sheet}: fuente inexistente {r[k]}')
    d['Economia']={k:r['valor'] for k,r in indexed(d['Economia'],'parametro_id').items()}
    d['Terreno']={k:[r['factor_'+t] for t in KEYS] for k,r in indexed(d['Terreno'],'grupo_terreno_id').items()}
    d['Mezcla_terreno']={k:r['participacion'] for k,r in indexed(d['Mezcla_terreno'],'terreno_id').items()}
    d['source_sha256']=sha(path)
    return d
def validate_vehicles(d):
    V=indexed(d['Vehiculos'],'vehiculo_id');R=indexed(d['Rendimiento'],'vehiculo_id');U=indexed(d['Utilizacion'],'vehiculo_id');E=d['Economia'];T=d['Terreno'];M=d['Mezcla_terreno']
    require(set(V)==set(R)==set(U),'Vehiculos, Rendimiento y Utilizacion requieren relación 1:1')
    needed='SALARIO AUXILIO PROVISION GASOLINA GASOLINA_EXTRA ACPM TASA_REAL RESIDUAL_VEH MANT_VEH IMPREVISTOS L_GAL FRACC_MOV FACT_VOL'.split()
    require(all(k in E and number(E[k]) for k in needed),'Economia incompleta o inválida')
    require(all(E[k]>0 for k in ('SALARIO','GASOLINA','GASOLINA_EXTRA','ACPM','L_GAL','FRACC_MOV','FACT_VOL')) and E['RESIDUAL_VEH']<1 and E['FRACC_MOV']<=1 and E['FACT_VOL']<=1,'Economia fuera de rango')
    require(set(M)==set(KEYS) and all(number(x) for x in M.values()) and abs(sum(M.values())-1)<1e-8,'Mezcla de terreno inválida')
    require(all(len(f)==5 and all(number(x,True) for x in f) for f in T.values()),'Factores de terreno inválidos')
    active=[]
    for k,v in V.items():
        r,u=R[k],U[k]
        require(v['activo'] in (0,1) and v['permite_peajes'] in (0,1),f'{k}: flags inválidos')
        require(v['energetico_id'] in ('GASOLINA','ACPM') and v['precio_energia_id'] in E and E[v['precio_energia_id']]>0 and v['grupo_terreno_id'] in T,f'{k}: energético/terreno inválido')
        require(v['precio_energia_id'] in (('GASOLINA','GASOLINA_EXTRA') if v['energetico_id']=='GASOLINA' else ('ACPM',)),f'{k}: precio energético incompatible')
        require(all(number(v[x],True) for x in ('carga_util_kg','carga_operativa_ref_kg','largo_util_m','ancho_util_m','alto_util_m','ejes')),f'{k}: dimensiones/carga inválidas')
        require(v['carga_util_kg']<=v['carga_operativa_ref_kg'] and (v['pbv_kg'] is None or number(v['pbv_kg'],True) and v['carga_operativa_ref_kg']<=v['pbv_kg']),f'{k}: capacidad excedida')
        step=50 if v['grupo_terreno_id']=='LIV' else 100
        require(v['carga_util_kg']%step==0,f'{k}: redondeo de carga inválido')
        require(v['distancia_max_km'] is None or number(v['distancia_max_km'],True),f'{k}: distancia máxima inválida')
        require(number(r['consumo_ref'],True) and r['unidad_consumo'] in ('km/gal','L/100km'),f'{k}: consumo inválido')
        require(all(number(u[x],True) for x in ('inversion_chasis_cop','vida_meses','factor_salarial','horas_utiles_mes','km_plan_anual','velocidad_ref_kmh')) and all(number(u[x]) for x in ('inversion_carroceria_cop','soat_anual_cop','otros_fijos_mes_cop')),f'{k}: utilización inválida')
        if v['activo']:active.append(k)
    require(active,'No hay vehículos activos')
    return {V[k]['clase_peaje'] for k in active}
def bool_si(v):return v=='SI'
def load_peajes(path):
    I='id_peaje nombre departamento municipio latitud longitud capa_v8 habilitar_ruta_v8 estado_operativo_v8 estado_tarifa_v8 sentido_v7 regla_cobro_v8 pendiente_v8 fuente_nueva_v8 fuente_coordenadas fuente_tarifa_v7 fecha_tarifa_v7 fuente_operacion_v7 calidad_xy_v7 esquema_id evidencia_esquema fuente_esquema sentido_tipo rumbo_cobro_grados rumbo_evidencia grupo_cobro_id politica_cobro observacion_integracion'.split()
    T='id_peaje categoria_original tarifa_nominal_COP cobro_efectivo_documentado_COP descripcion_vehiculo vigencia_desde fuente alcance resultado_revision_v7 estado_tarifa_v7 retirada_v8 mostrar_tarifa_v8 apto_tarifa_v8 fuente_v8 motivo_v8'.split()
    H='esquema_id clase_peaje categoria_original tipo_equivalencia condicion_aplicacion politica_seleccion fuente activo'.split()
    R='regla_id id_peaje grupo_cobro_id tipo_regla ventana_min requiere_tiquete condicion_aplicacion accion_predeterminada fuente estado_evidencia activo'.split()
    d=read(path,{'Inventario':I,'Tarifas':T,'Homologacion_peajes':H,'Reglas_cobro':R})
    stations=indexed(d['Inventario'],'id_peaje');tariffs={k:{} for k in stations};hom={};rules={}
    for r in d['Tarifas']:
        sid,c=r['id_peaje'],r['categoria_original'];require(sid in stations and isinstance(c,str) and c and c not in tariffs[sid],f'Tarifas: clave inválida {sid}/{c}')
        n,e=r['tarifa_nominal_COP'],r['cobro_efectivo_documentado_COP'];require((n is None or number(n)) and (e is None or number(e)),f'Tarifas {sid}/{c}: importe inválido')
        require(all(r[k] in ('SI','NO') for k in ('retirada_v8','mostrar_tarifa_v8','apto_tarifa_v8')),f'Tarifas {sid}/{c}: flags inválidos')
        tariffs[sid][c]={'nominal':n,'effective':e,'description':r['descripcion_vehiculo'] or '','date':str(r['vigencia_desde'] or ''),'source':r['fuente_v8'] or r['fuente'] or '','scope':r['alcance'] or '','review':r['resultado_revision_v7'] or '','status':r['estado_tarifa_v7'] or '','retired':bool_si(r['retirada_v8']),'visible':bool_si(r['mostrar_tarifa_v8']),'eligible':bool_si(r['apto_tarifa_v8']),'reason':r['motivo_v8'] or ''}
    keys=set()
    for r in d['Homologacion_peajes']:
        require(r['activo'] in (0,1),'Homologación: activo inválido')
        if not r['activo']:continue
        s,c,cat=r['esquema_id'],r['clase_peaje'],r['categoria_original'];key=(s,c,cat)
        require(s and c and key not in keys,f'Homologación duplicada/inválida {key}');keys.add(key)
        q=hom.setdefault(s,{}).setdefault(c,[])
        if cat is not None:q.append(cat)
    for r in indexed(d['Reglas_cobro'],'regla_id').values():
        require(r['id_peaje'] in stations,'Regla sin estación')
        if r['activo']==1:rules.setdefault(r['id_peaje'],[]).append(r)
    features=[]
    for sid,x in stations.items():
        lat,lng=x['latitud'],x['longitud'];require((lat is None and lng is None) or type(lat) in (float,int) and type(lng) in (float,int) and -90<=lat<=90 and -180<=lng<=180,f'{sid}: coordenadas inválidas')
        require(x['capa_v8'] in ('PRINCIPAL','ALERTA','OCULTO') and x['politica_cobro'] in ('EXCLUIDO_V8','SIN_VALOR_ESTIMABLE','PRESUPUESTO_CONDICIONADO'),f'{sid}: política/capa inválida')
        require(x['esquema_id'] in hom,f'{sid}: esquema sin homologación')
        ts=tariffs[sid];rr=rules.get(sid,[])
        p={'id':sid,'name':x['nombre'],'department':x['departamento'],'municipality':x['municipio'],'layer':x['capa_v8'],'routeEnabled':x['habilitar_ruta_v8']=='SI_CON_CATEGORIA_EXPLICITA','direction':x['sentido_v7'],'directionType':x['sentido_tipo'],'bearing':x['rumbo_cobro_grados'],'bearingEvidence':x['rumbo_evidencia'],'chargeStatus':x['estado_operativo_v8'],'tariffStatus':x['estado_tarifa_v8'],'tariffSource':x['fuente_tarifa_v7'],'tariffDate':str(x['fecha_tarifa_v7'] or ''),'operationSource':x['fuente_operacion_v7'],'coordinateSource':x['fuente_coordenadas'],'coordinateStatus':x['calidad_xy_v7'],'scheme':x['esquema_id'],'policy':x['politica_cobro'],'schemeEvidence':x['evidencia_esquema'],'schemeSource':x['fuente_esquema'],'chargeGroup':x['grupo_cobro_id'],'rule':x['regla_cobro_v8'],'notes':x['observacion_integracion'],'alerts':x['pendiente_v8'],'rules':rr,'tariffs':ts,'rates':{k:r['nominal'] for k,r in ts.items() if r['nominal'] is not None},'effectiveRates':{k:r['effective'] for k,r in ts.items() if r['effective'] is not None},'vehicleDescriptions':{k:r['description'] for k,r in ts.items() if r['description']}}
        features.append({'type':'Feature','geometry':None if lat is None else {'type':'Point','coordinates':[lng,lat]},'properties':p})
    return {'type':'FeatureCollection','version':'2026-v8','features':features},hom,sha(path)
def fnv(rows):
    h=2166136261
    for c in json.dumps(rows,ensure_ascii=False,separators=(',',':')):
        h=((h^ord(c))*16777619)&0xffffffff
    return h
def load_bootstrap():
    v=json.loads((ROOT/'data/vehiculos-bootstrap.json').read_text(encoding='utf-8'))
    t=json.loads((ROOT/'data/peajes-v8_1-bootstrap.json').read_text(encoding='utf-8'))
    g=json.loads((ROOT/'assets/peajes-colombia-2026-v8.geojson').read_text(encoding='utf-8'))
    tr=sorted([[f['properties']['id'],c,r.get('nominal'),r.get('effective'),r['visible'],r['retired'],r['eligible']] for f in g['features'] for c,r in f['properties']['tariffs'].items()])
    require(fnv(tr)==t['tariff_check_fnv'],'Snapshot V8 no coincide con tarifas V8.1 adjuntas')
    for row in t['extra']:
        sid,name,dep,mun,lat,lng,layer,direction,status,rule=row
        g['features'].append({'type':'Feature','geometry':None if lat is None else {'type':'Point','coordinates':[lng,lat]},'properties':{'id':sid,'name':name,'department':dep,'municipality':mun,'layer':layer,'direction':direction,'chargeStatus':status,'rule':rule,'routeEnabled':False,'tariffs':{},'rates':{}}})
    require(len(g['features'])==len(t['stations']),'Inventario bootstrap incompleto')
    for f in g['features']:
        p=f['properties'];sid=p['id'];p.update(t['stations'][sid]);p['chargeGroup']=p.pop('group');p['schemeEvidence']=p.pop('evidence')
        if sid=='la-libertad':p['rules']=[{'accion_predeterminada':'SIN_VALOR_ESTIMABLE'}]
        if sid in t['coordinateCorrections']:f['geometry']={'type':'Point','coordinates':t['coordinateCorrections'][sid]}
    rows=sorted([[p['id'],round(f['geometry']['coordinates'][0]*1e6) if f['geometry'] else None,round(f['geometry']['coordinates'][1]*1e6) if f['geometry'] else None,p['layer'],p['routeEnabled'],p['scheme'],p['policy'],p['directionType'],p['bearing'],p['chargeGroup']] for f in g['features'] for p in [f['properties']]])
    require(fnv(rows)==t['station_check_fnv'],'Snapshot no coincide con inventario V8.1 adjunto')
    return v,g,t['schemes'],t['source_sha256']
def compile_tariffs(g,hom,classes):
    for f in g['features']:
        p=f['properties'];s=p['scheme'];require(s in hom and classes<=set(hom[s]),f"{p['id']}: falta clase en homologación")
        rr=p.get('rules',[]);excluded=p['layer']=='OCULTO' or p['policy']=='EXCLUIDO_V8' or any(r['accion_predeterminada']=='EXCLUIR_V8' for r in rr)
        unavailable=p['policy']=='SIN_VALOR_ESTIMABLE' or any(r['accion_predeterminada']=='SIN_VALOR_ESTIMABLE' for r in rr)
        out={}
        for cls in sorted(classes):
            cats=hom[s][cls];result={'scheme':s,'categories':cats,'rateCOP':None,'lowCOP':None,'category':'','reason':'Sin tarifa estimable según maestro V8.1'}
            if excluded:result.update(excluded=True,reason='Excluido según maestro V8.1')
            elif not unavailable and cats:
                rates=[]
                for c in cats:
                    r=p['tariffs'].get(c,{});e,n=r.get('effective'),r.get('nominal')
                    if r.get('visible') and not r.get('retired'):
                        rate=e if number(e) else n if number(n,True) else None
                    else:rate=None
                    rates.append((c,rate))
                if all(x[1] is not None for x in rates):
                    cat,hi=max(rates,key=lambda x:x[1]);result.update(category=cat,rateCOP=hi,lowCOP=min(x[1] for x in rates),reason='Presupuesto condicionado V8.1 · '+str(p.get('schemeEvidence') or 'sin evidencia individual')+' · sentido y paso no certificados')
            out[cls]=result
        p['profileTariffs']=out
    return g
def generate():
    require(VEH.exists()==TOLL.exists(),'Deben cargarse ambos Excel maestros a data/ en el mismo cambio')
    if VEH.exists():
        v=load_vehicles(VEH);g,hom,tsha=load_peajes(TOLL);mode='excel'
    else:
        v,g,hom,tsha=load_bootstrap();mode='snapshot_verificado'
    classes=validate_vehicles(v);g=compile_tariffs(g,hom,classes)
    v.update(mode=mode,toll_sha256=tsha,classes=sorted(classes),terrain_keys=KEYS)
    OUT.write_text('// Generado por scripts/exportar_transporte.py. No editar.\nexport const TRANSPORT_MASTER='+json.dumps(v,ensure_ascii=False,allow_nan=False,separators=(',',':'))+';\n',encoding='utf-8')
    GEO.write_text(json.dumps(g,ensure_ascii=False,allow_nan=False,separators=(',',':')),encoding='utf-8')
    print('Transporte:',mode,len(v['Vehiculos']),'vehículos;',len(g['features']),'estaciones;',sum(len(f['properties']['tariffs']) for f in g['features']),'tarifas')
    return v
if __name__=='__main__':
    try:generate()
    except Exception as e:raise SystemExit('ERROR MAESTROS TRANSPORTE: '+str(e))
