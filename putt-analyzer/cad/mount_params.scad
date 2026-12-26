// =============================================================================
// Paràmetres compartits — Subjecció magnètica Putt Analyzer (ESP32-S3-1.75C)
// Totes les mides en mil·límetres (mm). Ajusta-les si canvies imants o tolerància.
// =============================================================================

$fn = 96; // Resolució suau per a cercles i filets

// --- Dimensions del dispositiu Waveshare ESP32-S3-Touch-AMOLED-1.75C ---
device_outer_d     = 49.0;   // Diàmetre exterior carcassa alumini (48.96 mm)
adapter_lip_h      = 1.4;    // Petita vora de centratge sobre la carcassa (0 = placa plana amb cinta VHB)
adapter_lip_wall   = 1.4;    // Gruix de la vora exterior

// --- Dimensions de la base magnètica al grip ---
base_outer_d       = 38.0;   // Diàmetre del disc sobre el cap del grip
base_thick         = 5.2;    // Gruix del disc base
adapter_thick      = 4.6;    // Gruix de l'adaptador posterior del dispositiu

// --- 4 Imants de neodimi (estàndard Ø6 x 2 mm N52) ---
magnet_d           = 6.0;    // Diàmetre real de l'imant
magnet_h           = 2.0;    // Gruix real de l'imant
magnet_tol         = 0.22;   // Folgança d'impressió per encaixar l'imant (press-fit / cianoacrilat)
magnet_ring_r      = 12.8;   // Radi del cercle on van els 4 imants (a 45°, 135°, 225°, 315°)

// --- Guia central antirotació en creu asimètrica (només encaixa a 0° exactes!) ---
cross_arm_w        = 4.2;    // Amplada dels braços de la creu
cross_arm_len      = 14.0;   // Longitud base dels braços
cross_nose_extra   = 3.0;    // Allargament extra cap a +X (objectiu) perquè no es pugui girar 90°/180°
cross_key_h        = 2.2;    // Alçada del relleu mascle
fit_clearance      = 0.25;   // Folgança entre mascle i femella (PETG/PLA)

// --- Cargol cònic per al forat posterior del grip de golf ---
stud_len           = 13.5;   // Longitud del pern que entra al grip
stud_base_d        = 6.8;    // Diàmetre a la base del pern
stud_tip_d         = 4.0;    // Diàmetre a la punta del pern
stud_pitch         = 2.2;    // Pas de les crestes (tipus rosca gruixuda per a goma)
stud_rib_depth     = 0.7;    // Profunditat de les crestes d'agafada

// Mòdul compartit: perfil 2D de la creu asimètrica (+X apunta cap a l'objectiu / forat)
module asymmetric_cross_2d(clearance = 0) {
    w = cross_arm_w + 2 * clearance;
    L = cross_arm_len + 2 * clearance;
    extra = cross_nose_extra;

    union() {
        // Braç vertical (eix Y: taló <-> punta)
        square([w, L], center = true);
        // Braç horitzontal (eix X) allargat cap a +X (objectiu)
        translate([extra / 2, 0])
            square([L + extra, w], center = true);
    }
}

// Posicions dels 4 imants en diagonal (eviten els braços de la creu)
module magnet_positions() {
    for (ang = [45, 135, 225, 315]) {
        rotate([0, 0, ang])
            translate([magnet_ring_r, 0, 0])
                children();
    }
}
