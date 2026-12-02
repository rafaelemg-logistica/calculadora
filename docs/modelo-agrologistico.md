# Calculadora Agrologística · Modelo de nodos y arcos

## Diccionario de entidades

| Entidad | Atributos | Regla |
|---|---|---|
| Producto | nombre, tipo de empaque, kg netos por unidad, número de unidades, madurez (mango), recuperación | Mango es plantilla; otros productos usan parámetros propios. |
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

Producto → ruta y nodos → servicios y transporte → resultado. El mapa permanece visible y se recalcula al crear, mover, eliminar, reordenar o seleccionar alternativa. Los parámetros avanzados se editan en un diálogo local y se aplican sin resetear nodos ni elecciones. Estado guardado en el navegador. Resultado por nodo/tramo, balance físico y económico, retorno y exportación JSON.

Se conserva la aplicación anterior en legacy-mango.html y sus pruebas para no perder comparabilidad histórica. Las pruebas nuevas cubren balance, selección, costos por tramo, retorno, empaques, tarifas, rutas aproximadas y presencia de activos. La validación automática no certifica servicios externos, vigencia de peajes, costos reales ni factibilidad de vías para camiones.

## Despacho por unidades de empaque

La entrada principal es el tipo de empaque, los kg netos reales por unidad (hasta su capacidad técnica) y el número entero de unidades. La capacidad de catálogo es un límite, no la cantidad efectivamente empacada. Q = N × q; tara = N × tara unitaria; bruto = Q + tara; volumen = N × largo × ancho × alto. El motor conserva las N unidades declaradas; para dimensionar la flota usa q real más tara por unidad, volumen y apilamiento. Si un servicio cambia la masa, se estima un reacomodo de la carga a razón de q kg/unidad. La merma durante un arco no elimina los empaques físicos. El modelo considera una presentación homogénea por despacho; los kg por unidad representan su contenido medio. La migración de operaciones anteriores conserva kg y número de empaques estimados, sin alterar nodos o tarifas. Cambiar parámetros no cambia silenciosamente el contenido declarado.
