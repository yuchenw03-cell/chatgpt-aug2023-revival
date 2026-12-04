"""Container-only stateful kernel. Host enforces time, memory and output bounds."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import socket
import stat
import uuid
import warnings

# Seed the writable matplotlib config dir with the font cache built into the
# image (see Dockerfile), so a fresh container does not rescan the CJK fonts.
_mpl_seed = Path('/opt/revival/mplconfig')
_mpl_dir = Path(os.environ.get('MPLCONFIGDIR', '/tmp/matplotlib'))
if _mpl_seed.is_dir() and not _mpl_dir.exists():
    try:
        shutil.copytree(_mpl_seed, _mpl_dir)
    except OSError:
        pass

from IPython.core.interactiveshell import InteractiveShell
from IPython.utils.capture import capture_output

ROOT = Path('/mnt/data')
MAX = 20 * 1024 * 1024
shell = InteractiveShell.instance()
shell.colors = 'nocolor'

# Warm start: load the libraries almost every analysis imports, without binding
# any names in the user namespace (user code still writes its own imports).
try:
    import numpy  # noqa: F401
    import pandas
    import matplotlib.pyplot  # noqa: F401
    pandas.set_option('display.max_columns', 50)
    pandas.set_option('display.width', 200)
except Exception:
    pass
# Keep library deprecation chatter out of the output shown to the model.
warnings.filterwarnings('ignore', category=FutureWarning)
warnings.filterwarnings('ignore', category=DeprecationWarning)
warnings.filterwarnings('ignore', category=PendingDeprecationWarning)

class LimitedText(io.StringIO):
    def write(self, value):
        remaining = max(0, 100_000 - self.tell())
        return super().write(value[:remaining])

def safe_path(name):
    p = ROOT / name
    if not p.is_relative_to(ROOT) or '..' in p.parts or p == ROOT:
        raise ValueError('Invalid sandbox path')
    current = ROOT
    for part in p.relative_to(ROOT).parts:
        current /= part
        if current.is_symlink():
            raise ValueError('Symbolic links are not downloadable')
    return p

def read_bytes(name):
    p = safe_path(name)
    fd = os.open(p, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_size > MAX:
            raise ValueError('File exceeds limit or is not regular')
        with os.fdopen(fd, 'rb', closefd=False) as f:
            data = f.read(MAX + 1)
        if len(data) > MAX:
            raise ValueError('File exceeds limit')
        return data
    finally:
        os.close(fd)

def inventory():
    result = {}
    visited = 0
    for folder, dirs, names in os.walk(ROOT, followlinks=False):
        dirs[:] = [d for d in dirs if not (Path(folder) / d).is_symlink()]
        for name in names:
            visited += 1
            if visited > 200:
                return result
            p = Path(folder) / name
            relative = str(p.relative_to(ROOT))
            try:
                data = read_bytes(relative)
                result[relative] = hashlib.sha256(data).hexdigest()
            except (OSError, ValueError):
                pass
    return result

def dispatch(request):
    op = request['op']
    if op == 'put':
        data = base64.b64decode(request['data'], validate=True)
        if len(data) > MAX:
            raise ValueError('Upload exceeds limit')
        p = safe_path(request['path'])
        fd = os.open(p, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
        try:
            if not stat.S_ISREG(os.fstat(fd).st_mode):
                raise ValueError('Not a regular file')
            with os.fdopen(fd, 'wb', closefd=False) as f:
                f.write(data)
        finally:
            os.close(fd)
        return {'ok': True}
    if op == 'get':
        return {'data': base64.b64encode(read_bytes(request['path'])).decode()}
    if op == 'run':
        before = inventory()
        # capture_output captures rich display data; bounded streams stop print floods.
        import sys
        with capture_output() as captured:
            out, err = LimitedText(), LimitedText()
            sys.stdout, sys.stderr = out, err
            result = shell.run_cell(request['code'], store_history=False)
            import matplotlib.pyplot as plt
            for number in plt.get_fignums()[:10]:
                plt.figure(number).savefig(ROOT / ('plot-' + uuid.uuid4().hex + '.png'), bbox_inches='tight')
            plt.close('all')
        logs = out.getvalue() + err.getvalue()
        for display in captured.outputs[:10]:
            if 'image/png' in display.data:
                data = base64.b64decode(display.data['image/png'])
                if len(data) <= MAX:
                    (ROOT / ('display-' + uuid.uuid4().hex + '.png')).write_bytes(data)
            elif 'text/plain' in display.data:
                logs += str(display.data['text/plain'])[:100_000]
        after = inventory()
        changed = [name for name, digest in after.items() if before.get(name) != digest]
        return {'ok': result.success, 'logs': logs[:100_000], 'files': changed[:30]}
    raise ValueError('Unknown operation')

with socket.socket(socket.AF_UNIX) as server:
    server.bind('/tmp/revival.sock')
    os.chmod('/tmp/revival.sock', 0o600)
    server.listen(4)
    while True:
        connection, _ = server.accept()
        with connection:
            try:
                chunks = []
                size = 0
                while True:
                    chunk = connection.recv(65536)
                    if not chunk:
                        break
                    size += len(chunk)
                    if size > 30 * 1024 * 1024:
                        raise ValueError('Request exceeds limit')
                    chunks.append(chunk)
                response = dispatch(json.loads(b''.join(chunks)))
            except BaseException as error:
                response = {'error': str(error)[:2000]}
            try:
                connection.sendall(json.dumps(response).encode())
            except (BrokenPipeError, ConnectionResetError):
                pass
