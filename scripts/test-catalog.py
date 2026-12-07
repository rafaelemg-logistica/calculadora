"""Regresiones históricas con datos congelados; restaura el maestro real al terminar."""
import shutil, subprocess
from exportar_catalogo import generate, ROOT, OUT
generate()
try:
    subprocess.run(["node","--test","tests/catalog.test.js"],cwd=ROOT,check=True)
    shutil.copy2(ROOT/"tests/fixtures/catalog-data.js",OUT)
    files=[str(p.relative_to(ROOT)) for p in sorted((ROOT/"tests").glob("*.test.js")) if p.name!="catalog.test.js"]
    subprocess.run(["node","--test",*files],cwd=ROOT,check=True)
finally:
    generate()
