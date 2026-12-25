// Siete bandas fijas para el mapa de tensión, con los colores del tráiler: de marfil (poco esfuerzo) a granate.
// Cada banda empieza en el doble de la anterior, hasta los 50 MPa del PLA. Con siete bandas iguales, a 15 kg
// casi toda la pieza caería en la primera y el mapa no diría nada. Las comparten la leyenda y la malla.
export const BANDAS_FEA = ['#ECE7DB', '#FADB94', '#FFB833', '#FF7D1A', '#FF4A12', '#D4141A', '#66051F'];
const N = BANDAS_FEA.length;
export const limites = techo => [0, ...Array.from({ length: N }, (_, i) => techo / 2 ** (N - 1 - i))];
// La misma cuenta que hace el sombreador de visor3d.js en cada píxel.
export const bandaDe = (mpa, techo) => Math.max(0, Math.min(N - 1, mpa > 0 ? Math.floor(Math.log2(mpa / techo) + N) : 0));
