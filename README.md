# Calculadora Agrologística · RAP-E Región Central

Aplicación: https://rafaelemg-logistica.github.io/calculadora/

Herramienta de planeación para estimar costos agrologísticos en la Región Central de Colombia. El modelo representa operaciones mediante nodos de origen, servicios intermedios y destino, conectados por tramos de transporte.

## Uso
1. Seleccione un producto del catálogo o registre otro. El sistema sugiere el empaque y su peso neto.
2. Ubique el origen, destino y nodos intermedios.
3. Configure los servicios logísticos, sus recursos y productividad.
4. Defina vehículos, conservación, peajes, pérdidas y alcance del recorrido.
5. Consulte el costo estimado del envío, indicadores, mapa y desagregación por lugar y tramo.

## Fuentes y metodología
- Productos y empaques: [Excel maestro](data/26_01_12_Productos_Empaques.xlsx), con referencias técnicas y comerciales.
- Transporte y peajes: [maestros de transporte](docs/maestros-transporte.md) y base V8/V8.1.
- Costos de operación: modelo paramétrico con referencia metodológica SICE-TAC; no equivale a tarifa oficial.
- Servicios: costos por recursos, tiempo y productividad.
- Rutas y terreno: OSRM, OpenStreetMap, DANE MGN y datos de elevación, según disponibilidad.
- Manual de mango AGROSAVIA–RAP-E (2025), DOI 10.21930/agrosavia.manual.7408041.

## Documentación
- [Modelo agrologístico](docs/modelo-agrologistico.md).
- [Catálogo de productos y empaques](docs/catalogo-productos-empaques.md).
- [Maestros de transporte y peajes](docs/maestros-transporte.md).
- [Modelo de transporte V3](docs/modelo-transporte-v3.md).
- [Modelo integral V4](docs/modelo-v4.md).

La interfaz utiliza la identidad visual de RAP-E Región Central: logotipo, paleta institucional, controles accesibles, mapa y diseño adaptable. Los importes son estimaciones de planeación; las restricciones y supuestos se documentan en los modelos correspondientes.

## Desarrollo y publicación
Ejecute `npm run dev` para generar los datos y servir la aplicación localmente, y `npm test` para validar los maestros y las regresiones. GitHub Actions genera y verifica el paquete de publicación. El módulo histórico de mango se conserva para regresiones metodológicas y compatibilidad; la aplicación vigente es `index.html`.
