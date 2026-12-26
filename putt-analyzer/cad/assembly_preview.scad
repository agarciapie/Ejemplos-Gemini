// =============================================================================
// Vista d'acoblament explosionada (només per visualitzar a OpenSCAD — no imprimir)
// =============================================================================

include <mount_params.scad>
use <grip_magnetic_base.scad>
use <device_rear_adapter.scad>

explode_gap = 12.0; // Canvia a 0 per veure l'encaix tancat!

// 1. Base fixa al grip (negre mat)
color([0.16, 0.17, 0.20])
    grip_magnetic_base();

// Imants a la base (platejats)
color([0.78, 0.80, 0.84])
    translate([0, 0, base_thick - magnet_h])
        magnet_positions()
            cylinder(h = magnet_h, d = magnet_d);

// 2. Adaptador posterior del dispositiu
translate([0, 0, base_thick + explode_gap]) {
    color([0.22, 0.24, 0.28])
        device_rear_adapter();

    // Imants a l'adaptador
    color([0.78, 0.80, 0.84])
        magnet_positions()
            cylinder(h = magnet_h, d = magnet_d);

    // 3. Silueta simplificada de la placa Waveshare ESP32-S3-Touch-AMOLED-1.75C
    translate([0, 0, adapter_thick + 0.4]) {
        color([0.12, 0.13, 0.15])
            cylinder(h = 13.5, d = device_outer_d);
        // Pantalla AMOLED activa (Ø43.76 mm)
        translate([0, 0, 13.5])
            color([0.05, 0.05, 0.05])
                cylinder(h = 0.4, d = 43.76);
        // Arc verd indicador superior (+X cap a l'objectiu)
        translate([16, 0, 13.95])
            color([0.13, 0.77, 0.37])
                cube([2.2, 14, 0.3], center = true);
    }
}
