# ElegooSlicer oficial (trae perfiles de unas 65 marcas) y OpenSCAD, aparte del visor y sin salida a la red.
FROM ubuntu:24.04
ARG VERSION=1.5.3.5
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openscad python3 python3-numpy python3-scipy python3-pip libegl1 libglu1-mesa libopengl0 libgl1 libgtk-3-0t64 libwebkit2gtk-4.1-0 libgstreamer-plugins-base1.0-0 libjpeg-turbo8 libsecret-1-0 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir --break-system-packages --no-deps trimesh==4.6.10
ADD --checksum=sha256:7b3b3f08e0d0d51bb472c85865d1be9b0c28385423daba1cb0c3b225d0101afc https://github.com/elegooofficial/ElegooSlicer/releases/download/v${VERSION}/ElegooSlicer_Linux_V${VERSION}.AppImage /opt/e.AppImage
RUN cd /opt && chmod +x e.AppImage && ./e.AppImage --appimage-extract >/dev/null && mv squashfs-root elegoo && rm e.AppImage && chmod -R a+rX elegoo
ENV APPDIR=/opt/elegoo LD_LIBRARY_PATH=/opt/elegoo/lib:/opt/elegoo/lib/orca-runtime:/opt/elegoo/bin LC_ALL=C PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 HOME=/tmp
WORKDIR /app
COPY *.py *.json ./
USER 1000
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD python3 -c "import urllib.request as u;u.urlopen('http://127.0.0.1:8090/salud',timeout=2)"
CMD ["python3", "servidor.py"]
