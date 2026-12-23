from pathlib import Path
from datetime import datetime
import base64
import subprocess

ROOT = Path(__file__).resolve().parent
subprocess.run(['npm', 'run', 'build'], cwd=ROOT, check=True)
template = (ROOT / 'src/template.html').read_text(encoding='utf-8')
css = (ROOT / 'src/style.css').read_text(encoding='utf-8')
js = (ROOT / 'dist/app.js').read_text(encoding='utf-8').replace('</script', '<\\/script')
glb = base64.b64encode((ROOT / 'Tesla_Model_3_Highland.glb').read_bytes()).decode('ascii')
stamp = datetime.now().strftime('%Y%m%d_%H%M')
out = ROOT / f'Tesla_Model_3_Highland_互動展示_{stamp}.html'
html = template.replace('__CSS__', css).replace('"__GLB_BASE64__"', '"' + glb + '"').replace('__JS__', js)
out.write_text(html, encoding='utf-8')
print(out)
print(f'HTML bytes: {out.stat().st_size:,}')
