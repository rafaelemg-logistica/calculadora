"""Build Pages with an immutable module graph; no third-party dependencies."""
from pathlib import Path
import os, re, shutil, subprocess, argparse, json, hashlib
from exportar_catalogo import generate, MASTER
from exportar_transporte import generate as generate_transport
ROOT = Path(__file__).resolve().parents[1]
sha = os.environ.get("GITHUB_SHA") or subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
if not re.fullmatch(r"[0-9a-f]{40}", sha):
    raise ValueError("Expected a full Git commit SHA")
parser=argparse.ArgumentParser()
parser.add_argument("--test-fixture",action="store_true",help="Solo regresión; salida separada de producción")
args=parser.parse_args()
generate()
transport=generate_transport()
dist = ROOT / ("dist-fixture" if args.test_fixture else "dist")
if dist.exists():
    shutil.rmtree(dist)
site = dist / "calculadora"
site.mkdir(parents=True)
for folder in ("src", "assets", "docs", "data"):
    shutil.copytree(ROOT / folder, site / folder)
for name in ("index.html", "advanced.html", "legacy-mango.html", "README.md", ".nojekyll"):
    shutil.copy2(ROOT / name, site / name)
release = site / "releases" / sha
if args.test_fixture:
    shutil.copy2(ROOT / "tests/fixtures/catalog-data.js", site / "src/catalog-data.js")
    (site / 'src/transport-data.js').write_text('export const TRANSPORT_MASTER=null;\n',encoding='utf-8')
shutil.copytree(site / "src", release / "src")
shutil.copytree(ROOT / "assets", release / "assets")
index = site / "index.html"
html = index.read_text(encoding="utf-8")
html, n = re.subn(r"\./src/agro-app\.js\?v=\d+", f"./releases/{sha}/src/agro-app.js", html)
if n != 1:
    raise ValueError(f"Expected exactly one application entry, found {n}")
html = re.sub(r"\./src/agro\.css\?v=\d+", f"./releases/{sha}/src/agro.css", html)
index.write_text(html, encoding="utf-8")
(site / "release.json").write_text(json.dumps({"commit":sha,"catalog_sha256":None if args.test_fixture else hashlib.sha256(MASTER.read_bytes()).hexdigest(),"transport_mode":transport["mode"],"vehicle_sha256":transport["source_sha256"],"toll_sha256":transport["toll_sha256"],"test_fixture":args.test_fixture})+"\n",encoding="utf-8")
print("Pages build:", site, sha)
