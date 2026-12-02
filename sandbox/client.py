import socket, sys
with socket.socket(socket.AF_UNIX) as s:
    s.connect('/tmp/revival.sock')
    s.sendall(sys.stdin.buffer.read())
    s.shutdown(socket.SHUT_WR)
    while True:
        chunk = s.recv(65536)
        if not chunk:
            break
        sys.stdout.buffer.write(chunk)
