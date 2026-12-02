# Calculadora Agrologística · RAP-E Región Central

Aplicación: https://rafaelemg-logistica.github.io/calculadora/

Calculadora multiproducto basada en nodos geográficos y arcos de transporte. Incluye una plantilla técnica de mango fresco, catálogo editable de servicios, rutas alternativas, peajes, conservación y retorno de toda la flota. Para otros productos se registra el nombre y se ajustan los parámetros técnicos.

- Seleccione producto, unidad de empaque, kg netos por unidad y número entero de empaques. El peso total, tara y volumen se calculan automáticamente; después ubique origen/destino.
- Agregue nodos intermedios, ubíquelos o arrástrelos, reordénelos y elija servicios en el paso independiente de Servicios (nodo activo identificado por número, nombre y color).
- En el paso Transporte, configure flota continua o relevo, conservación, pérdidas y peajes por tramo.
- Consulte resultado por nodo y arco; aplique parámetros avanzados sin perder la operación.

El cálculo de servicios utiliza estimaciones explícitas y ajustables. Las recomendaciones de mango proceden de AGROSAVIA–RAP-E (2025), DOI 10.21930/agrosavia.manual.7408041. SICE-TAC sirve como referencia metodológica, no como resultado oficial.

Documentación: docs/modelo-agrologistico.md. El motor anterior se conserva para regresión en legacy-mango.html. Ejecutar npm test para validar motores y controles. Para uso local: python3 -m http.server 5173.

## Interfaz

Diseño visual inspirado en los principios de claridad, jerarquía y accesibilidad de Apple HIG, con logotipo y colores RAP-E. Cinco pasos, superficies neutras, controles nativos, mapa visible y colores de nodos/tramos conservados. Adaptación desde 320 px y soporte para movimiento reducido. La capa visual no modifica el motor, rutas, almacenamiento ni lógica de la operación.

Peajes: catálogo nacional Colombia 2026 V5, con 207 registros (196 geolocalizados), clasificación operativa y tarifas efectivas. Revisión manual desactivada hasta confirmación; categorías y valores por estación editables. Véase docs/modelo-agrologistico.md.

Catálogo operativo vigente: Colombia 2026 V8 (1819 tarifas, 196 estaciones; geometría heredada V5). Selección explícita de categoría apta. Estaciones de alerta o no habilitadas no se cobran automáticamente.

**Alcance vigente (v10):** envío desde origen hasta destino, sin logística inversa ni costos de regreso. Las versiones históricas se conservan en el repositorio.
