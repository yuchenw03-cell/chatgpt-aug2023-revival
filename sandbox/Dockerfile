FROM python:3.12-slim
RUN pip install --no-cache-dir ipython==9.8.0 numpy==2.3.5 pandas==2.3.3 matplotlib==3.10.7 pillow==13.0.0 openpyxl==3.1.5 pypdf==7.2.0 xlrd==2.0.2 \
 && useradd --uid 1000 --create-home sandbox
RUN python -m pip install --no-cache-dir --upgrade pip==26.3
COPY runner.py client.py /opt/revival/
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 MPLBACKEND=Agg MPLCONFIGDIR=/tmp/matplotlib IPYTHONDIR=/tmp/ipython OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 HOME=/tmp
USER 1000:1000
WORKDIR /mnt/data
CMD ["python", "/opt/revival/runner.py"]
