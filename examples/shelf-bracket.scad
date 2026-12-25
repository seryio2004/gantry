// Wall-mounted shelf bracket
fondo = 90;      // arm reach (mm)
alto = 80;       // wall plate height (mm)
ancho = 24;      // width (mm)
grosor = 5;      // plate and arm thickness (mm)
nervio = 5;      // diagonal rib thickness (mm)
tornillo = 4.4;  // screw hole diameter (mm)
$fn = 64;

module placa() difference() {
  cube([grosor, ancho, alto]);
  for (z = [16, alto - 14]) translate([-1, ancho/2, z]) rotate([0, 90, 0]) { cylinder(d = tornillo, h = grosor + 2); translate([0, 0, grosor - 1.4]) cylinder(d1 = tornillo, d2 = tornillo + 5, h = 2.5); }
}
module brazo() translate([0, 0, alto - grosor]) hull() { cube([1, ancho, grosor]); translate([fondo - 6, 0, 0]) cube([6, ancho, grosor]); }
module lateral() translate([0, ancho/2 + nervio/2, 0]) rotate([90, 0, 0]) linear_extrude(nervio) difference() {
  polygon([[0, 0], [grosor, 0], [fondo - 4, alto - grosor], [fondo - 4, alto], [0, alto]]);
  offset(r = 3) offset(delta = -3 - nervio*1.3) polygon([[grosor-6, 14], [grosor-6, alto - grosor+6], [fondo - 18, alto - grosor+6]]);
}
union() { placa(); brazo(); difference(){ lateral(); for (z = [16]) translate([grosor, ancho/2, z]) rotate([0, 90, 0]) cylinder(d = 10, h = 30);} }

