# Para la batería de validación: la imagen de Gantry más Akantu y gmsh. No se despliega.
FROM gantry:local
USER root
RUN apt-get update && apt-get install -y --no-install-recommends calculix-ccx libglu1-mesa libgomp1 libxcursor1 libxft2 libxinerama1 && /opt/calculo/bin/pip install --no-cache-dir pytetwild==0.4.2 akantu==5.0.7.post1 gmsh==5.0.0
