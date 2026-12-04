FROM python:3.12-slim
# CJK font so Chinese / Japanese / Korean chart labels render. Only the Sans
# collections are kept (the Serif ones add ~45 MB and are not used by default).
RUN apt-get update \
 && apt-get install -y --no-install-recommends fonts-noto-cjk \
 && rm -f /usr/share/fonts/opentype/noto/NotoSerifCJK-*.ttc \
 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt /opt/revival/requirements.txt
# Packages' bundled test suites (~170 MB) are never imported at runtime; they
# are removed in the same layer so they do not count toward the image size.
RUN pip install --no-cache-dir --timeout 120 --retries 8 -r /opt/revival/requirements.txt \
 && find /usr/local/lib/python3.12/site-packages -depth -type d -name tests -exec rm -rf {} + \
 && useradd --uid 1000 --create-home sandbox
RUN python -m pip install --no-cache-dir --upgrade pip==26.3
COPY matplotlibrc selfcheck.py /opt/revival/
ENV MATPLOTLIBRC=/opt/revival/matplotlibrc
# Build the font cache once; runner.py copies it into the writable MPLCONFIGDIR
# so a fresh container does not spend seconds rescanning fonts.
RUN MPLCONFIGDIR=/opt/revival/mplconfig python -c "import matplotlib.font_manager" \
 && chmod -R a+rX /opt/revival
# Read by the server (server/docker-sandbox.ts imageLibraries) for the prompt.
LABEL revival.libraries="pandas,numpy,matplotlib,seaborn,SciPy,statsmodels,scikit-learn,SymPy,NetworkX,Pillow,openpyxl,XlsxWriter,xlrd,pyxlsb,odfpy,pypdf,pdfplumber,python-docx,python-pptx,ReportLab,BeautifulSoup (bs4),tabulate,charset-normalizer"
COPY runner.py client.py /opt/revival/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MPLBACKEND=Agg MPLCONFIGDIR=/tmp/matplotlib IPYTHONDIR=/tmp/ipython OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 LOKY_MAX_CPU_COUNT=1 HOME=/tmp
USER 1000:1000
WORKDIR /mnt/data
CMD ["python", "/opt/revival/runner.py"]
