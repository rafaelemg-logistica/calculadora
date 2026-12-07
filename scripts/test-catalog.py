"""Regresiones históricas con datos congelados; restaura el maestro real al terminar."""
import shutil, subprocess
from exportar_catalogo import generate, ROOT, OUT
from exportar_transporte import generate as generate_transport, OUT as TRANSPORT_OUT
generate()
generate_transport()
try:
    subprocess.run(["node","--test","tests/catalog.test.js","tests/master-fleet.test.js"],cwd=ROOT,check=True)
    shutil.copy2(ROOT/"tests/fixtures/catalog-data.js",OUT)
    TRANSPORT_OUT.write_text("export const TRANSPORT_MASTER=null;\n",encoding="utf-8")
    files=[str(p.relative_to(ROOT)) for p in sorted((ROOT/"tests").glob("*.test.js")) if p.name not in ("catalog.test.js","master-fleet.test.js")]
    subprocess.run(["node","--test",*files],cwd=ROOT,check=True)
finally:
    generate()
    generate_transport()
