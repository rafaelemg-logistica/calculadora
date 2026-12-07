# Fuente única de productos y empaques

**Único archivo que debe actualizar el administrador:** `data/26_01_12_Productos_Empaques.xlsx`. Se conserva exactamente el Excel suministrado (sin el sufijo de descarga "(1)"). Reemplazar el archivo con el mismo nombre y ruta en main; no subir versiones paralelas.

## Flujo automático
Al confirmar el cambio en main, GitHub Actions valida las cuatro hojas, genera src/catalog-data.js, prueba la selección de todos los productos/estados/alternativas en el sitio real, ejecuta las regresiones históricas con un catálogo congelado exclusivamente de prueba, y construye/publica la versión real. La publicación no modifica el Excel. Si alguna validación falla, no se publica y el sitio anterior permanece. No se necesitan ediciones de JS ni comandos locales para actualizar el catálogo. La carpeta dist-fixture jamás se publica. El módulo generado no se versiona. release.json incluye SHA256 del Excel y commit.

## Reglas del Excel
- Conservar nombres de hojas y columnas, encabezados en fila 1, ID estable (minúsculas, dígitos y guion bajo). No usar generic como ID de producto.
- Productos: un registro por producto, estados separados por |, estado predeterminado incluido; rechazo porcentaje (2.3 significa 2,3 %, no 0.023).
- Empaques: un registro por ID, metros, kg, apilamiento entero, retornable booleano o sí/no, geometría rigido/flexible.
- Producto_empaque: una fila por producto/estado/empaque; prioridad 1 exactamente una por estado, demás únicas; kg sugerido <= máximo recomendado <= nominal; apilamiento <= nominal.
- Costos_empaques: exactamente una fila por empaque, precio COP, usos enteros, reposición en puntos porcentuales, fecha ISO o fecha Excel. Referencias requeridas. Valores de entrada literales; no fórmulas ni errores en los campos exportados. Las columnas de volumen/costo calculadas y la hoja Inicio no controlan la selección. La tabla resumen Inicio del archivo recibido conserva referencias de la V1: papa muestra 25 kg aunque la prioridad 1 del maestro es 50 kg. La calculadora utiliza Producto_empaque.
- Agregar filas debajo de encabezados (el lector reconoce filas con datos aunque no se amplíe la tabla de Excel). No dejar registros a medias. No eliminar IDs en uso sin considerar operaciones guardadas.
- La lista muestra exclusivamente los productos del Excel y la opción Otro producto. Las operaciones guardadas con productos retirados se migran a Otro conservando el nombre, peso, cantidades y nodos. Si se añade su ID al maestro, aparecerá automáticamente como opción del catálogo. Los ajustes del usuario son locales a la operación y no alteran el Excel.

## Selección
Se carga prioridad 1 automáticamente al elegir producto/estado. Alternativa recomendada carga su peso sugerido y respeta el límite técnico. Una alternativa no recomendada conserva la capacidad y el apilamiento propios del empaque y muestra una advertencia de escenario. La ficha técnica detallada se retira del primer paso; los parámetros siguen en Avanzados y las fuentes en el Excel. La cantidad de empaques se conserva, por lo que cambiar peso modifica la masa. Un usuario puede editar parámetros en Avanzados. Para una operación guardada, se conserva selección y peso; no cambia silenciosamente su carga. En nuevas operaciones se aplican valores actuales. Papa: saco 50 kg, prioridad 1 del archivo recibido; 25 kg prioridad 2. Este escenario no certifica manipulación manual segura. Las fuentes y supuestos permanecen tal como están en el archivo.

## Desarrollo local (opcional)
npm run dev genera antes de servir; npm test valida maestro y prueba regresiones. No editar src/catalog-data.js. `python3 scripts/build-pages.py` genera el sitio real.

## Valor de empaque incluido en el precio del producto
Se calcula siempre el valor de referencia de los empaques requeridos, usando el precio por uso y reposición para retornables o el precio de adquisición para desechables. Si el usuario marca que el precio del producto ya incluye el empaque, la distribución del costo muestra ese valor como referencia no sumada (costo incremental cero). Si no lo marca, el mismo importe se suma al total logístico. No cambia el peso, el número de empaques ni la lógica de reutilización. La calculadora no estima el precio de compra del producto.
