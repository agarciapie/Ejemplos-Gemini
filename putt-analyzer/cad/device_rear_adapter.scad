// =============================================================================
// Peça 2: Adaptador posterior magnètic per a Waveshare ESP32-S3-Touch-AMOLED-1.75C
// S'acobla al darrere de la carcassa d'alumini (cinta 3M VHB 0.8 mm) deixant lliures
// el port USB-C i els botons laterals PWR / BOOT.
// Exportar a STL des d'OpenSCAD: F6 (Render) -> File -> Export as STL
// =============================================================================

include <mount_params.scad>

module device_rear_adapter() {
    outer_d = device_outer_d + (adapter_lip_h > 0 ? adapter_lip_wall * 2 : 0);

    difference() {
        union() {
            // Disc principal posterior
            cylinder(h = adapter_thick, d = device_outer_d);

            // Vora baixa opcional de centratge al voltant de la base de la carcassa d'alumini
            if (adapter_lip_h > 0) {
                translate([0, 0, adapter_thick - 0.01])
                    difference() {
                        cylinder(h = adapter_lip_h, d = outer_d);
                        translate([0, 0, -0.1])
                            cylinder(h = adapter_lip_h + 0.5, d = device_outer_d + 0.35);
                    }
            }
        }

        // Rebaix femella de la creu asimètrica (cara inferior Z=0 que encaixa amb la base del grip)
        translate([0, 0, -0.05])
            linear_extrude(height = cross_key_h + 0.35)
                asymmetric_cross_2d(clearance = fit_clearance);

        // 4 allotjaments per als imants de neodimi Ø6x2 mm (encarats amb la base)
        translate([0, 0, -0.05])
            magnet_positions()
                cylinder(h = magnet_h + 0.25, d = magnet_d + magnet_tol);

        // Marca triangular d'alineació (+X = objectiu) per enganxar l'adaptador ben orientat a la placa
        translate([device_outer_d / 2 - 0.6, 0, adapter_thick / 2])
            rotate([0, 90, 0])
                cylinder(h = 2.5, r = 1.5, $fn = 3);
    }
}

device_rear_adapter();
