"""Build Pages with an immutable module graph; no third-party dependencies."""
from pathlib import Path
import os, re, shutil, subprocess
ROOT = Path(__file__).resolve().parents[1]
sha = os.environ.get("GITHUB_SHA") or subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
if not re.fullmatch(r"[0-9a-f]{40}", sha):
    raise ValueError("Expected a full Git commit SHA")
dist = ROOT / "dist"
if dist.exists():
    shutil.rmtree(dist)
site = dist / "calculadora"
site.mkdir(parents=True)
for folder in ("src", "assets", "docs", "data"):
    shutil.copytree(ROOT / folder, site / folder)
for name in ("index.html", "advanced.html", "legacy-mango.html", "README.md", ".nojekyll"):
    shutil.copy2(ROOT / name, site / name)
release = site / "releases" / sha
shutil.copytree(ROOT / "src", release / "src")
shutil.copytree(ROOT / "assets", release / "assets")
index = site / "index.html"
html = index.read_text(encoding="utf-8")
html, n = re.subn(r"\./src/agro-app\.js\?v=\d+", f"./releases/{sha}/src/agro-app.js", html)
if n != 1:
    raise ValueError(f"Expected exactly one application entry, found {n}")
html = html.replace("./src/agro.css?v=11", f"./releases/{sha}/src/agro.css")
index.write_text(html, encoding="utf-8")
(site / "release.json").write_text('{"commit":"' + sha + '"}\n', encoding="utf-8")
print("Pages build:", site, sha)
