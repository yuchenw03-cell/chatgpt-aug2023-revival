"""Sandbox image self-check: imports, memory, CJK chart text and document output.

Run inside the image (network off), e.g. via `npm run smoke:sandbox`.
Prints one JSON object; exit code 1 if any check fails.
"""
import json
import os
import resource
import shutil
import sys
import time
import warnings
from pathlib import Path

seed = Path('/opt/revival/mplconfig')
target = Path(os.environ.get('MPLCONFIGDIR', '/tmp/matplotlib'))
if seed.is_dir() and not target.exists():
    shutil.copytree(seed, target)

OUT = Path(os.environ.get('SELFCHECK_DIR', '/tmp/selfcheck'))
OUT.mkdir(parents=True, exist_ok=True)
MODULES = [
    'numpy', 'pandas', 'matplotlib.pyplot', 'PIL', 'openpyxl', 'pypdf', 'xlrd',
    'scipy', 'scipy.stats', 'scipy.optimize', 'statsmodels.api', 'sklearn',
    'sklearn.cluster', 'sklearn.linear_model', 'seaborn', 'sympy', 'networkx',
    'docx', 'pptx', 'reportlab', 'pdfplumber', 'xlsxwriter', 'tabulate', 'bs4',
    'charset_normalizer', 'pyxlsb', 'odf',
]
report = {'imports': {}, 'failures': []}

def rss_mb():
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)

start = time.perf_counter()
for name in MODULES:
    t = time.perf_counter()
    try:
        __import__(name)
        report['imports'][name] = round(time.perf_counter() - t, 3)
    except Exception as error:  # noqa: BLE001
        report['failures'].append(f'import {name}: {error}')
report['import_all_seconds'] = round(time.perf_counter() - start, 2)
report['peak_rss_after_imports_mb'] = rss_mb()

# CJK chart: any "missing from font" / "findfont" warning is a failure.
import matplotlib.pyplot as plt
from matplotlib import font_manager
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter('always')
    fig, ax = plt.subplots()
    ax.bar(['一月', '二月', '三月'], [3, -1, 4])
    ax.set_title('月度销售额 · 月次売上 · Monthly sales')
    ax.set_xlabel('月份')
    fig.savefig(OUT / 'cjk.png')
    plt.close(fig)
font_warnings = [str(w.message) for w in caught if 'font' in str(w.message).lower() or 'glyph' in str(w.message).lower()]
if font_warnings:
    report['failures'].append('CJK chart warnings: ' + '; '.join(font_warnings[:3]))
report['cjk_font'] = font_manager.findfont('Noto Sans CJK JP', fallback_to_default=False) if any(
    f.name == 'Noto Sans CJK JP' for f in font_manager.fontManager.ttflist) else None
if not report['cjk_font']:
    report['failures'].append('Noto Sans CJK font not registered with matplotlib')

# Documents.
try:
    import docx
    d = docx.Document(); d.add_heading('报告', 0); d.add_paragraph('测试段落'); d.save(OUT / 'test.docx')
    import pptx
    p = pptx.Presentation(); s = p.slides.add_slide(p.slide_layouts[1]); s.shapes.title.text = 'スライド'; p.save(OUT / 'test.pptx')
    from reportlab.pdfgen import canvas
    c = canvas.Canvas(str(OUT / 'test.pdf')); c.drawString(72, 720, 'Self-check PDF'); c.save()
    import pandas as pd
    pd.DataFrame({'a': [1, 2], 'b': ['x', 'y']}).to_excel(OUT / 'test.xlsx', index=False, engine='xlsxwriter')
    report['documents'] = sorted(p.name for p in OUT.iterdir())
except Exception as error:  # noqa: BLE001
    report['failures'].append(f'documents: {error}')

# A small real workload across the core analysis stack.
try:
    import numpy as np
    import statsmodels.api as sm
    from sklearn.cluster import KMeans
    rng = np.random.default_rng(0)
    x = rng.normal(size=(2000, 3))
    y = x @ [1.5, -2.0, 0.5] + rng.normal(size=2000)
    sm.OLS(y, sm.add_constant(x)).fit()
    KMeans(n_clusters=4, n_init=3, random_state=0).fit(x)
except Exception as error:  # noqa: BLE001
    report['failures'].append(f'workload: {error}')
report['peak_rss_mb'] = rss_mb()
report['ok'] = not report['failures']
print(json.dumps(report, ensure_ascii=False, indent=1))
sys.exit(0 if report['ok'] else 1)
