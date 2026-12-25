// Siete bandas planas de 0 a la resistencia del material. Lo más cargado es lo más claro. Las comparten la leyenda y la malla.
export const BANDAS_FEA = ['#3A3A3A', '#6B2A10', '#A33510', '#FF4500', '#FF8A3C', '#FFC890', '#FFFFFF'];
// La misma cuenta que hace el sombreador de visor-fea.js en cada píxel.
export const bandaDe = (mpa, techo) => Math.max(0, Math.min(BANDAS_FEA.length - 1, Math.floor((mpa / techo) * BANDAS_FEA.length)));
