# Calculadora Agrologística · Modelo de nodos y arcos

## Diccionario de entidades

| Entidad | Atributos | Regla |
|---|---|---|
| Producto | nombre, unidad de empaque, kg netos/unidad, número de unidades, kg netos derivados, madurez (mango), recuperación | Mango es plantilla; otros productos usan parámetros propios. |
| Nodo | id estable, rol, coordenadas, posición, servicios ordenados | Origen y destino obligatorios; hasta diez intermedios editables. |
| Servicio | categoría, tarifa COP, unidad (kg/lote/kg-día), costo fijo, horas, descarte, adición de kg | Se cobra sobre su entrada; la adición solo se admite en consolidación del mismo producto. |
| Tramo | IDs origen/destino, alternativa vial, vehículo, conservación, peajes, merma | Ruta de ida y consulta independiente de regreso. |
| Operación | flota continua o relevo, catálogo técnico, selección de rutas | Conserva respuestas al aplicar parámetros. |

## Matriz de servicios (sugerencias, no obligatorios)

| Grupo | Origen | Intermedio | Destino |
|---|---|---|---|
| Alistamiento | selección, clasificación, lavado, secado, desinfección, empaque | recepción, selección, clasificación, lavado, empaque | recepción, selección, clasificación, reempaque |
| Consolidación | consolidación | consolidación | opcional |
| Transformación | transformación | transformación | transformación |
| Comercio intermedio | opcional | comercio intermedio | comercio |
| Almacenamiento | ambiente | ambiente | ambiente |
| Conservación | preenfriamiento, encerado, refrigeración | preenfriamiento, encerado, refrigeración | frío, conservación en góndola |

Para mango: García Muñoz et al. (2025), *Cosecha, poscosecha, transformación de mango y aprovechamiento de biomasa residual*, AGROSAVIA–RAP-E, https://doi.org/10.21930/agrosavia.manual.7408041. Figura 22 (p. 49): flujo de operaciones. Pp. 49–57: acondicionamiento, empaques (20 kg verdes; 10 kg maduros o pequeños); pp. 58–62: transporte, almacenamiento (13 °C, 85–90 % HR como referencia general) y comercialización; pp. 63–75: transformación. La recomendación de temperatura depende de variedad/madurez. El manual no establece tarifas monetarias de estos servicios; las tarifas iniciales son aproximaciones editables. El transporte frío no modela automáticamente vida útil o reducción de pérdidas.

## Reglas de cálculo

Para cada servicio, C = fijo + tarifa × (kg de entrada, 1 lote o kg × horas/24). Salida = entrada − descarte + adiciones. Por tramo, los kg de salida del nodo se transportan y la merma física declarada se resta para la recepción siguiente. El rechazo final se aplica antes de los servicios en destino; no duplicar pérdidas ya registradas. Balance: kg iniciales + adiciones − descartes y rechazo = kg aceptados.

La flota continua es la máxima requerida entre tramos, conserva vehículo, recorre la secuencia en ambos sentidos y paga disposición una vez. El relevo asigna flotas independientes por arco con regreso a su base, utiliza conjuntos de empaques distintos y calcula el uso/recuperación de cada conjunto. No modela retornos parciales de empaques liberados antes del destino. Las capacidades verifican peso bruto, volumen y apilamiento de cajas enteras. En flota continua, los servicios de un nodo intermedio suponen espera del vehículo. El cargue/descargue se añade en origen/destino y cuando hay servicios intermedios o transferencia. La transformación es un servicio de costo/tiempo y descarte declarado, no un cambio automático del producto de entrada ni conversión industrial. La consolidación solo suma cantidades del mismo producto.

Transporte generalizado: combustible según perfil de terreno y peso, partes, llantas, insumos, tiempo, frío, peajes y disposición. No equivale a SICE-TAC oficial. Peajes candidatos por proximidad, editables por tramo/sentido o manuales. El perfil vial no es inferido automáticamente. Sin ruta OSRM, distancia aproximada señalada.

## Interfaz y auditoría

Producto → Ruta → Servicios → Transporte → Resultado. Servicios muestra un solo nodo activo con número, nombre y color coincidentes con el mapa. Transporte muestra la configuración general y un tramo activo identificado en naranja. El mapa permanece visible y se recalcula al crear, mover, eliminar, reordenar o seleccionar alternativa. Los parámetros avanzados se editan en un diálogo local y se aplican sin resetear nodos ni elecciones. Estado guardado en el navegador. Resultado por nodo/tramo, balance físico y económico, retorno. No se ofrece exportación en la interfaz pública.

Se conserva la aplicación anterior en legacy-mango.html y sus pruebas para no perder comparabilidad histórica. Las pruebas nuevas cubren balance, selección, costos por tramo, retorno, empaques, tarifas, rutas aproximadas y presencia de activos. La validación automática no certifica servicios externos, vigencia de peajes, costos reales ni factibilidad de vías para camiones.

## Despacho por unidad de empaque

El usuario indica tipo de empaque, peso neto efectivo por unidad (positivo y no superior a su capacidad de referencia) y número entero positivo de unidades. Q = N × q; peso bruto = Q + N × tara; volumen exterior = N × largo × ancho × alto. El motor usa el número físico de empaques, no el cociente entre masa y capacidad nominal. Para tramos posteriores a servicios que alteran la masa se estima la cantidad de unidades redondeando hacia arriba con el peso neto declarado por unidad; se presupone redistribución de producto y no se modela aún el seguimiento individual de cajas. El campo anterior de kg es derivado, no editable. Las operaciones anteriores se migran a unidades estimadas y peso medio conservando la masa. Reducir la capacidad nominal por debajo del peso declarado se rechaza sin modificar la operación.

## Resultados y conciliación visual

En pantallas superiores a 900 px, el resultado presenta los indicadores generales a la izquierda y el mapa activo a la derecha; en pantallas pequeñas las cifras se muestran primero y el mapa debajo. La distribución de costos ocupa el ancho completo después de ambos. Cada lugar muestra sus servicios y los cuatro componentes adicionales ya calculados por el motor: cargue, descargue, tiempo vehicular y refrigeración en operaciones/espera. El detalle se muestra incluso sin servicios seleccionados. Los tramos desagregan ida, regreso, costo fijo y preparación de frío. Los valores visibles en pesos enteros se concilian distribuyendo los residuos entre los conceptos existentes; no se agrega un rubro de costo ni se altera el motor. Al entrar o volver al paso Resultado se enfoca y desplaza al resumen; actualizar una ruta no obliga a regresar al inicio.

## Peajes Colombia 2026 V5

Fuente entregada por el usuario: data/Peajes_Colombia_2026_V5.csv (207 filas, 153 columnas, 24 departamentos). GeoJSON operativo: assets/peajes-colombia-2026-v5.geojson, 196 coordenadas y 11 geometrías nulas. Se conservan 63 columnas de categorías nominales en la fuente y sus valores disponibles en el GeoJSON, cobros efectivos V5, estado, sentido, restricciones, grupo, fecha y fuentes. Candidatos preliminares (95) se incluyen como estimaciones si existe tarifa; revisión manual (91, 86 geolocalizados) desactivada por defecto; excluidos (21) no entran en coincidencias. Cero efectivo explícito prevalece sobre nominal; nominal cero o vacío no confirma gratuidad. Categorías específicas por estación con descripción vehicular requieren selección del usuario. La categoría general del vehículo es referencia editable, no asignación certificada nacional. Ajustes por estación, vehículo, tramo y sentido; se conservan los importes manuales por tramo, se descartan ajustes individuales de la base regional al migrar. Grupos de cobro y restricciones generan avisos; no se deducen exenciones ni se valida factibilidad vial automáticamente. Se conserva el umbral espacial de 160 m, solo geometría vial OSRM, no líneas estimadas. La base regional histórica permanece para regresión de la aplicación anterior.

Los candidatos repetidos en distintos tramos y los grupos de cobro que atraviesan paradas generan avisos de revisión; no se asume exención ni paso duplicado automáticamente. Amoladero conserva sus categorías especiales sin geometría y por tanto no entra en el mapa.

## Actualización V8 (sustituye V5 operativa)
Fuente: data/Peajes_Colombia_2026_V8_tarifas.csv. 1819 filas tarifarias, 196 estaciones, 121 PRINCIPAL, 57 ALERTA, 18 OCULTO; cruce exacto con geometría V5: 189 ubicadas y 7 sin coordenadas. La V8 no contiene coordenadas. 65 estaciones habilitadas por categoría explícita y 409 filas aptas; 4 categorías retiradas se conservan como evidencia pero no aparecen en el selector. Solo se suma una categoría visible, no retirada y apta cuando la estación PRINCIPAL está habilitada y el usuario elige categoría explícita; no se infiere por código global del vehículo. ALERTA y PRINCIPAL no habilitadas son informativas; OCULTO no se muestra. Cero efectivo se conserva como dato, no implica habilitación. Ajustes manuales globales por tramo permanecen disponibles; la migración borra ajustes individuales V5 para evitar arrastre. No se revalida geografía ni tarifas externas.

## Auditoría del regreso
Cada tramo consulta rutas OSRM en ambos sentidos y permite escoger alternativas independientes. El mapa muestra y encuadra exclusivamente la ida, sus alternativas y peajes asociados. La geometría de regreso se consulta y calcula de forma independiente; su selector queda en Transporte → Ajustar recorrido de regreso, sin dibujar el retorno. En continuo, todas las unidades retornan por las paradas en orden inverso; en relevo cada flota regresa a su base. Sin carga comercial ni refrigeración durante el retorno. Empaques del último tramo (continuo) o de cada tramo (relevo), recuperación redondeada hacia abajo, sin anidamiento. Cargue/descargue por peso vacío (25/20 COP/kg por defecto) y tiempo de vehículos que transportan empaques (0,5 h por operación; estimaciones editables). Lavado en costo de empaque y subtotal informativo de regreso sin duplicar. Disposición fija y frío inicial permanecen en el servicio de ida. Tiempo de regreso suma conducción y manejo; en relevo es suma de tramos, no tiempo transcurrido de flotas concurrentes. La copia de categorías V8 es explícita, solo para estaciones coincidentes, sin copiar precios personalizados ni exclusiones. Se advierte costo incompleto por peajes sin revisar. No se acredita carga comercial de retorno, descuentos condicionados ni viabilidad de camiones por OSRM.

## Alcance vigente: envío hasta destino
La versión 10 elimina el regreso de vehículos y empaques de la calculadora pública. No consulta geometrías de regreso, ni suma circulación, peajes, manipulación o lavado por recuperación. Conserva adquisición/costo por uso y reposición de empaques como costos del envío si no están incluidos en el producto. Las operaciones anteriores conservan producto, nodos, servicios y ajustes de ida; se descartan ajustes específicos de regreso. Las secciones históricas anteriores describen versiones sustituidas.

## Inclusión estimada de peajes (versión 12)
Se reemplaza la restricción previa de habilitación V8 por inclusión automática de todas las estaciones geolocalizadas próximas al recorrido (hasta 300 m para V8). Las estaciones de todas las capas se muestran, incluyendo alertas y registros antes ocultos. Se usa descripción del vehículo cuando permite mapear categoría ordinaria; si no, categoría configurada de referencia, sin inventar categorías faltantes ni recuperar tarifas retiradas. Se prioriza cobro efectivo documentado, incluido cero, luego nominal. Aforos sin recaudo, desmontados, cobro eliminado, suspensión documentada o instalación pendiente no generan cobro nominal histórico; pueden revisarse y editarse. Las tarifas faltantes no se suman y no significan gratuidad. Las incertidumbres se señalan con «Se debe confirmar valor, sentido u otro». No se valida dirección ni factibilidad vial; no se infieren peajes en línea de contingencia. Se conservan ajustes manuales y exclusión explícita del usuario. El costo es solo hasta destino.
