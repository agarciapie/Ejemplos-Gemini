// =============================================================================
// Peça 1: Base magnètica fixa al grip del putter
// Exportar a STL des d'OpenSCAD: F6 (Render) -> File -> Export as STL
// Impressió recomanada: PETG, 0.16 mm, 4 perímetres, cara plana cap avall (o suport mínim al cargol).
// =============================================================================

include <mount_params.scad>

module grip_stud() {
    // Cos cònic principal
    cylinder(h = stud_len, d1 = stud_base_d, d2 = stud_tip_d);

    // Crestes còniques gruixudes per subjectar-se fermament dins el forat de goma del grip
    num_ribs = floor((stud_len - 2.0) / stud_pitch);
    for (i = [0 : num_ribs - 1]) {
        z0 = 1.6 + i * stud_pitch;
        t  = z0 / stud_len;
        d_local = stud_base_d * (1 - t) + stud_tip_d * t;
        translate([0, 0, z0])
            cylinder(h = stud_pitch * 0.65, d1 = d_local + stud_rib_depth * 2, d2 = d_local);
    }

    // Petit filet de reforç a la base del pern per resistir esforços laterals
    cylinder(h = 1.8, d1 = stud_base_d + 3.2, d2 = stud_base_d);
}

module grip_magnetic_base() {
    union() {
        // Disc principal amb xamfrà suau
        difference() {
            union() {
                // Base inferior bisellada
                cylinder(h = 1.2, d1 = base_outer_d - 2.0, d2 = base_outer_d);
                translate([0, 0, 1.2])
                    cylinder(h = base_thick - 1.2, d = base_outer_d);
            }

            // 4 allotjaments per als imants de neodimi Ø6x2 mm (arran de la cara superior)
            translate([0, 0, base_thick - (magnet_h + 0.15)])
                magnet_positions()
                    cylinder(h = magnet_h + 0.5, d = magnet_d + magnet_tol);

            // Marca triangular d'alineació a la vora (+X = direcció cap a l'objectiu / perpendicular a la cara)
            translate([base_outer_d / 2 - 0.6, 0, base_thick / 2])
                rotate([0, 90, 0])
                    cylinder(h = 2.0, r = 1.6, $fn = 3);
        }

        // Guia central antirotació en creu asimètrica (sobresurt cap amunt)
        translate([0, 0, base_thick - 0.01])
            linear_extrude(height = cross_key_h, scale = 0.96)
                asymmetric_cross_2d(clearance = 0);

        // Cargol cònic inferior que s'enrosca al grip
        translate([0, 0, 0.01])
            mirror([0, 0, 1])
                grip_stud();
    }
}

grip_magnetic_base();
